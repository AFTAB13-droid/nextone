import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import ChatService from "@/services/chatService";

export async function PATCH(
  req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const actor = await requireAuth();
    const body = await req.json();
    const messageId = params.id;

    if (body.action === "edit") {
      if (!body.text || !body.text.trim()) {
        return NextResponse.json({ error: "Message text cannot be empty" }, { status: 400 });
      }
      const message = await ChatService.editMessage(actor, messageId, body.text);
      return NextResponse.json({ success: true, message });
    }

    if (body.action === "pin") {
      const res = await ChatService.togglePinMessage(actor, messageId);
      return NextResponse.json({ success: true, ...res });
    }

    if (body.action === "bookmark") {
      const res = await ChatService.toggleBookmark(actor.userId, messageId);
      return NextResponse.json({ success: true, ...res });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update message";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const actor = await requireAuth();
    const { searchParams } = new URL(req.url);
    const mode = searchParams.get("mode") === "everyone" ? "everyone" : "me";

    const res = await ChatService.deleteMessage(actor, params.id, mode);
    return NextResponse.json(res);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to delete message";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
