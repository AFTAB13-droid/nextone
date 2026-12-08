import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import ChatService from "@/services/chatService";

export async function GET(req: Request) {
  try {
    const actor = await requireAuth();
    const { searchParams } = new URL(req.url);

    if (searchParams.get("allBookmarked") === "true") {
      const messages = await ChatService.getBookmarkedMessages(actor.userId);
      return NextResponse.json({ messages });
    }

    const conversationId = searchParams.get("conversationId");
    if (!conversationId) {
      return NextResponse.json({ error: "conversationId is required" }, { status: 400 });
    }

    const since = searchParams.get("since") || undefined;
    const search = searchParams.get("search") || undefined;
    const bookmarkedOnly = searchParams.get("bookmarkedOnly") === "true";

    const data = await ChatService.getMessages(actor.userId, conversationId, {
      since,
      search,
      bookmarkedOnly,
    });
    return NextResponse.json(data);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load messages";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requireAuth();
    const body = await req.json();

    if (!body.conversationId) {
      return NextResponse.json({ error: "conversationId is required" }, { status: 400 });
    }

    const message = await ChatService.sendMessage(actor, body);
    return NextResponse.json({ success: true, message }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to send message";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
