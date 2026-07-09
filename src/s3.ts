import type { ApiConfig } from "./config";

export async function uploadVideoToS3(
    cfg: ApiConfig, key: string, tempFilePath: string, contentType: string
) {
    const s3 = cfg.s3Client;
    const videoData = await Bun.file(tempFilePath).arrayBuffer();
    await s3.write(key, videoData, { bucket: cfg.s3Bucket, type: contentType });
}