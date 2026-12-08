import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import ChatService from "@/services/chatService";

export async function POST(req: NextRequest) {
  try {
    const session = await requireAuth();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const { messageIds, mode } = body || {};

    if (!Array.isArray(messageIds) || messageIds.length === 0) {
      return NextResponse.json({ error: "messageIds array is required" }, { status: 400 });
    }

    const deleteMode = mode === "everyone" ? "everyone" : "me";
    const result = await ChatService.bulkDeleteMessages(session, messageIds, deleteMode);
    return NextResponse.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to bulk delete messages";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
