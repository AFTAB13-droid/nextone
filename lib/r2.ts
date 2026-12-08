import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export const MAX_CHAT_FILE_BYTES = 300 * 1024 * 1024; // 300 MB

let r2Client: S3Client | null = null;

export function getR2Client(): S3Client {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;

  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error("Cloudflare R2 credentials are not configured in environment");
  }

  if (!r2Client) {
    r2Client = new S3Client({
      region: "auto",
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });
  }

  return r2Client;
}

export async function createR2PresignedUpload(params: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  userId: string;
}): Promise<{ uploadUrl: string; publicUrl: string; key: string }> {
  if (params.sizeBytes <= 0 || params.sizeBytes > MAX_CHAT_FILE_BYTES) {
    throw new Error("File size must be between 1 byte and 300 MB");
  }

  const bucket = process.env.R2_BUCKET_NAME || "nexton-media-app";
  const publicBase = (process.env.R2_PUBLIC_URL || "").replace(/\/+$/, "");

  const safeName = params.fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
  const key = `chat/${params.userId}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`;

  const client = getR2Client();
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: params.mimeType || "application/octet-stream",
  });

  const uploadUrl = await getSignedUrl(client, command, { expiresIn: 600 });
  const publicUrl = publicBase ? `${publicBase}/${key}` : uploadUrl.split("?")[0];

  return { uploadUrl, publicUrl, key };
}
