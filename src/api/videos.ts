import { respondWithJSON } from "./json";

import { type ApiConfig } from "../config";
import { type BunRequest } from "bun";
import { getBearerToken, validateJWT } from "../auth";
import { BadRequestError, UserForbiddenError } from "./errors";
import { getVideo, updateVideo, type Video } from "../db/videos";
import { uploadVideoToS3 } from "../s3";
import path from "node:path"
import { rm } from "fs/promises"
export async function handlerUploadVideo(cfg: ApiConfig, req: BunRequest) {
	const { videoId } = req.params as { videoId: string };

	const token = getBearerToken(req.headers);
	const userId = validateJWT(token, cfg.jwtSecret);

	const videoMeta = getVideo(cfg.db, videoId);
	if (!videoMeta || videoMeta.userID != userId) {
		throw new UserForbiddenError("you are not authorized to do this action");
	}

	const MAX_UPLOAD_SIZE = 1024 * 1024 * 1024; // 1GB
	const formData = await req.formData();
	const file = formData.get("video");
	if (!(file instanceof File)) {
		throw new BadRequestError("missing video file");
	}
	if (file.size > MAX_UPLOAD_SIZE) {
		throw new BadRequestError("Exceeded max size limit: " + MAX_UPLOAD_SIZE);
	}
	if (file.type != "video/mp4") {
		throw new BadRequestError("uploaded file must be video");
	}
	const key = `${videoId}.mp4`;
	const tempFilePath = `/temp/${key}`;
	let modifiedVidPath: string | undefined;
	try {
		// process the video file to be uploaded to s3
		await Bun.write(tempFilePath, file);
		modifiedVidPath = await processVideoForFastStart(tempFilePath);
		const aspectRatio = await getVideoAspectRatio(modifiedVidPath);
		const keyWithPrefix = `${aspectRatio}/${videoId}.mp4`;

		await uploadVideoToS3(cfg, keyWithPrefix, modifiedVidPath, file.type);
		// update DB
		videoMeta.videoURL = `${cfg.s3CfDistribution}/${keyWithPrefix}`;
		updateVideo(cfg.db, videoMeta);
	} finally {
		// cleanup
		await rm(tempFilePath, { force: true });
		if (modifiedVidPath) {
			await rm(modifiedVidPath, { force: true });
		}
	}
	return respondWithJSON(200, videoMeta);
}

export async function getVideoAspectRatio(filePath: string) {
	const proc = Bun.spawn(["ffprobe",
		"-v", "error", "-select_streams", "v:0",
		"-show_entries", "stream=width,height", "-of", "json",
		filePath]);
	const [stdoutText, stderrText, exitCode] = await Promise.all([
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
		proc.exited
	]);

	if (exitCode !== 0) {
		throw new Error(stderrText || "something went wrong");
	}

	const { width, height } = JSON.parse(stdoutText).streams[0];
	if (!width || !height) {
		throw new Error("missing video dimension");
	}
	const ratio = width / height;
	if (Math.abs(ratio - 9 / 16) < 0.02) {
		return "portrait";
	} else if (Math.abs(ratio - 16 / 9) < 0.02) {
		return "landscape"
	} else { return "other"; }
}


export async function processVideoForFastStart(inputFilePath: string) {
	// 1. create output file (appended '.processed' to file name)
	const pathParsed = path.parse(inputFilePath);
	pathParsed.name += ".processed";
	pathParsed.base = `${pathParsed.name}${pathParsed.ext}`;
	const outputFilePath = path.format(pathParsed);

	// 2. move metadata to the start of video file
	const proc = Bun.spawn(["ffmpeg", "-y",
		"-i", inputFilePath, "-movflags", "faststart",
		"-map_metadata", "0", "-codec", "copy", "-f", "mp4",
		outputFilePath], {
		stderr: "pipe"
	});

	const [exitCode, stderrText] = await Promise.all(
		[proc.exited, new Response(proc.stderr).text()]
	);
	if (exitCode !== 0) {
		throw new Error(stderrText || "something went wrong");
	}
	return outputFilePath;

}