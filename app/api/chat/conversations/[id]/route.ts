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
    const conversationId = params.id;

    if (body.action === "read") {
      const res = await ChatService.markConversationRead(actor.userId, conversationId);
      return NextResponse.json(res);
    }

    if (body.action === "mute") {
      const res = await ChatService.toggleMute(actor.userId, conversationId);
      return NextResponse.json({ success: true, ...res });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update conversation";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
