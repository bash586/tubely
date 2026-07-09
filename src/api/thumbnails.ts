import { getBearerToken, validateJWT } from "../auth";
import { respondWithJSON } from "./json";
import { getVideo, updateVideo } from "../db/videos";
import type { ApiConfig } from "../config";
import type { BunRequest } from "bun";
import { BadRequestError, NotFoundError, UserForbiddenError } from "./errors";
import path from "path";
import { randomBytes } from "crypto";


export async function handlerUploadThumbnail(cfg: ApiConfig, req: BunRequest) {
  const { videoId } = req.params as { videoId?: string };
  if (!videoId) {
    throw new BadRequestError("Invalid video ID");
  }

  const token = getBearerToken(req.headers);
  const userID = validateJWT(token, cfg.jwtSecret);

  console.log("uploading thumbnail for video", videoId, "by user", userID);

  const MAX_UPLOAD_SIZE = 10 << 20; // 10MB in bytes
  const formData = await req.formData();
  const file = formData.get("thumbnail");
  if (!(file instanceof File)) {
    throw new BadRequestError("thumbnail file missing");
  }
  if (file.size > MAX_UPLOAD_SIZE) {
    throw new BadRequestError("max size limit exceeded (10MB)");
  }
  const mediaType = file.type;

  const fileExtention = mediaType?.split("/")[1];
  if (!fileExtention || !(fileExtention == "png" || fileExtention == "jpeg")) {
    throw new BadRequestError("invalid media type, expected mime type (e.g. image/png)");
  }
  const fileName = `${randomBytes(32).toString("base64url")}.${fileExtention}`;
  const destination = path.join(cfg.assetsRoot, fileName);
  const arrayBuffer = await file.arrayBuffer();
  await Bun.write(destination, arrayBuffer);

  const videoMeta = getVideo(cfg.db, videoId);
  if (!videoMeta || videoMeta.userID != userID) {
    throw new UserForbiddenError("user is not the author");
  }
  const thumbnailUrl = `http://localhost:${cfg.port}/assets/${fileName}`;
  videoMeta.thumbnailURL = thumbnailUrl;

  updateVideo(cfg.db, videoMeta);
  return respondWithJSON(200, videoMeta);
}
