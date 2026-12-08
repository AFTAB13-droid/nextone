import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import ChatService from "@/services/chatService";

export async function GET(req: Request) {
  try {
    const actor = await requireAuth();
    const { searchParams } = new URL(req.url);

    if (searchParams.get("unreadOnly") === "true") {
      const totalUnread = await ChatService.getTotalUnreadCount(actor.userId);
      return NextResponse.json({ totalUnread });
    }

    const conversations = await ChatService.listConversations(actor.userId);
    return NextResponse.json({ conversations });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load conversations";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requireAuth();
    const body = await req.json();

    if (body.type === "group") {
      const conversation = await ChatService.createGroupConversation(actor, {
        name: body.name,
        description: body.description,
        memberIds: body.memberIds || [],
      });
      return NextResponse.json({ success: true, conversation }, { status: 201 });
    }

    if (!body.targetUserId) {
      return NextResponse.json({ error: "targetUserId is required" }, { status: 400 });
    }

    const conversation = await ChatService.getOrCreateDirectConversation(
      actor.userId,
      body.targetUserId
    );
    return NextResponse.json({ success: true, conversation });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create conversation";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
