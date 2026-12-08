import fs from "node:fs";
import path from "node:path";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

const accountId = process.env.R2_ACCOUNT_ID;
const accessKeyId = process.env.R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
const bucketName = process.env.R2_BUCKET_NAME || "nexton-media-app";
const publicUrl = (
  process.env.R2_PUBLIC_URL || "https://pub-81b4a4e922c24e3a8e95650e83458a72.r2.dev"
).replace(/\/+$/, "");

if (!accountId || !accessKeyId || !secretAccessKey) {
  console.error("Missing R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, or R2_SECRET_ACCESS_KEY");
  process.exit(1);
}

const desktopPkg = JSON.parse(
  fs.readFileSync(path.resolve("desktop/package.json"), "utf8")
);
const version = desktopPkg.version;
const distDir = path.resolve("desktop/dist");
const exeFiles = fs
  .readdirSync(distDir)
  .filter((f) => f.toLowerCase().endsWith(".exe") && !f.toLowerCase().includes("blockmap"));

if (exeFiles.length === 0) {
  console.error("No .exe installer found in desktop/dist");
  process.exit(1);
}

const exePath = path.join(distDir, exeFiles[0]);
const exeBuffer = fs.readFileSync(exePath);
const stat = fs.statSync(exePath);
const versionedFileName = `Nexton-Setup-${version}.exe`;

const client = new S3Client({
  region: "auto",
  endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId, secretAccessKey },
});

async function upload(key, body, contentType, cacheControl) {
  await client.send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: cacheControl,
    })
  );
  console.log(`Uploaded: ${publicUrl}/${key}`);
}

await upload(
  `releases/${versionedFileName}`,
  exeBuffer,
  "application/vnd.microsoft.portable-executable",
  "public, max-age=31536000, immutable"
);

await upload(
  "releases/Nexton-Setup-latest.exe",
  exeBuffer,
  "application/vnd.microsoft.portable-executable",
  "public, max-age=60"
);

const latestManifest = {
  version,
  fileName: versionedFileName,
  url: `${publicUrl}/releases/${versionedFileName}`,
  latestUrl: `${publicUrl}/releases/Nexton-Setup-latest.exe`,
  sizeBytes: stat.size,
  updatedAt: new Date().toISOString(),
};

await upload(
  "releases/latest.json",
  JSON.stringify(latestManifest, null, 2),
  "application/json",
  "no-cache, no-store, must-revalidate"
);

console.log("Desktop release published:", latestManifest);
