import { NextResponse } from "next/server";
import ChatService from "@/services/chatService";

export async function GET() {
  try {
    const dispatchedCount = await ChatService.dispatchDueScheduledMessages();
    return NextResponse.json({ success: true, dispatchedCount });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Cron error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
