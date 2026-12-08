import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { createR2PresignedUpload, MAX_CHAT_FILE_BYTES } from "@/lib/r2";

export async function POST(req: Request) {
  try {
    const actor = await requireAuth();
    const { fileName, mimeType, sizeBytes } = await req.json();

    if (!fileName || typeof sizeBytes !== "number") {
      return NextResponse.json({ error: "fileName and sizeBytes are required" }, { status: 400 });
    }

    if (sizeBytes > MAX_CHAT_FILE_BYTES) {
      return NextResponse.json(
        { error: "File exceeds the maximum 300 MB limit and cannot be sent." },
        { status: 400 }
      );
    }

    const signed = await createR2PresignedUpload({
      fileName,
      mimeType: mimeType || "application/octet-stream",
      sizeBytes,
      userId: actor.userId,
    });

    return NextResponse.json({ success: true, ...signed });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to sign upload";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
