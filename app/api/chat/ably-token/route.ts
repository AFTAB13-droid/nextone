import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getAblyRest } from "@/lib/ably";

export async function GET() {
  try {
    const actor = await requireAuth();
    const client = getAblyRest();
    if (!client) {
      return NextResponse.json({ fallback: true }, { status: 200 });
    }

    const tokenRequest = await client.auth.createTokenRequest({
      clientId: actor.userId,
    });
    return NextResponse.json(tokenRequest);
  } catch {
    return NextResponse.json({ fallback: true }, { status: 200 });
  }
}
