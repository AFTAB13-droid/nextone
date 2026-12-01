import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import { requireAuth } from "@/lib/auth";
import ScreenSignal from "@/models/ScreenSignal";

export async function POST(req: Request) {
  try {
    const actor = await requireAuth();
    const body = await req.json();
    await connectToDatabase();

    const { action } = body;

    if (action === "request") {
      if (actor.role !== "admin" && actor.role !== "manager") {
        return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
      }
      const { sessionId, targetUserId, offer, screenIndex } = body;
      if (!sessionId || !targetUserId || !offer) {
        return NextResponse.json({ error: "Missing sessionId, targetUserId, or offer" }, { status: 400 });
      }

      // Stop any stale active sessions for this target user
      await ScreenSignal.updateMany(
        { targetUserId, status: { $in: ["pending", "answered"] } },
        { $set: { status: "stopped" } }
      );

      const signal = await ScreenSignal.create({
        sessionId,
        targetUserId,
        adminId: actor.userId,
        status: "pending",
        screenIndex: typeof screenIndex === "number" ? screenIndex : 0,
        offer: typeof offer === "string" ? offer : JSON.stringify(offer),
      });

      return NextResponse.json({ success: true, signal });
    }

    if (action === "answer") {
      const { sessionId, answer } = body;
      if (!sessionId || !answer) {
        return NextResponse.json({ error: "Missing sessionId or answer" }, { status: 400 });
      }

      const signal = await ScreenSignal.findOneAndUpdate(
        { sessionId, targetUserId: actor.userId, status: { $ne: "stopped" } },
        {
          $set: {
            answer: typeof answer === "string" ? answer : JSON.stringify(answer),
            status: "answered",
          },
        },
        { new: true }
      );

      return NextResponse.json({ success: true, signal });
    }

    if (action === "ice") {
      const { sessionId, candidate, senderRole } = body;
      if (!sessionId || !candidate) {
        return NextResponse.json({ error: "Missing sessionId or candidate" }, { status: 400 });
      }

      const candStr = typeof candidate === "string" ? candidate : JSON.stringify(candidate);
      const field = senderRole === "admin" ? "adminIceCandidates" : "employeeIceCandidates";

      await ScreenSignal.findOneAndUpdate(
        { sessionId },
        { $push: { [field]: candStr } }
      );

      return NextResponse.json({ success: true });
    }

    if (action === "stop") {
      const { sessionId } = body;
      if (sessionId) {
        await ScreenSignal.findOneAndUpdate({ sessionId }, { $set: { status: "stopped" } });
      }
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Screen signal error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function GET(req: Request) {
  try {
    const actor = await requireAuth();
    const { searchParams } = new URL(req.url);
    const mode = searchParams.get("mode");
    const sessionId = searchParams.get("sessionId");

    await connectToDatabase();

    if (mode === "employee") {
      // Find latest pending or active session for this employee within last 2 minutes
      const cutoff = new Date(Date.now() - 120 * 1000);
      const signal = await ScreenSignal.findOne({
        targetUserId: actor.userId,
        status: { $in: ["pending", "answered"] },
        createdAt: { $gte: cutoff },
      })
        .sort({ createdAt: -1 })
        .lean();

      return NextResponse.json({ signal: signal || null });
    }

    if (sessionId) {
      const signal = await ScreenSignal.findOne({ sessionId }).lean();
      if (!signal) {
        return NextResponse.json({ signal: null });
      }
      if (
        actor.role !== "admin" &&
        actor.role !== "manager" &&
        signal.targetUserId.toString() !== actor.userId
      ) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
      }
      return NextResponse.json({ signal });
    }

    return NextResponse.json({ error: "Missing query parameter" }, { status: 400 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Screen signal fetch error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
