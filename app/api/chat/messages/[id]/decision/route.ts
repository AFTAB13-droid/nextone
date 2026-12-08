import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import ChatService from "@/services/chatService";

export async function POST(
  req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const actor = await requireAuth(["admin", "manager"]);
    const body = await req.json();

    if (body.decision !== "approved" && body.decision !== "rejected") {
      return NextResponse.json({ error: "Invalid decision" }, { status: 400 });
    }

    const message = await ChatService.decideRequestMessage(
      actor,
      params.id,
      body.decision,
      body.reason
    );
    return NextResponse.json({ success: true, message });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to process request decision";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
