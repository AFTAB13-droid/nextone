import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import { requireAuth } from "@/lib/auth";
import User from "@/models/User";
import NotificationService from "@/services/notificationService";

export async function POST(req: Request) {
  try {
    const actor = await requireAuth();
    const body = await req.json().catch(() => ({}));
    await connectToDatabase();

    if (body.action === "ack") {
      await User.findByIdAndUpdate(actor.userId, {
        $set: { desktopWakeRequestedAt: null },
      });
      return NextResponse.json({ success: true });
    }

    if (actor.role !== "admin" && actor.role !== "manager") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { targetUserId } = body;
    if (!targetUserId) {
      return NextResponse.json({ error: "targetUserId is required" }, { status: 400 });
    }

    await User.findByIdAndUpdate(targetUserId, {
      $set: { desktopWakeRequestedAt: new Date() },
    });

    await NotificationService.createNotification(
      targetUserId,
      "Open Nexton Desktop App",
      `${actor.name} requested your Nexton Desktop App to connect & sync.`,
      "/employee?wakeDesktop=1",
      "system"
    );

    return NextResponse.json({
      success: true,
      message: "Sync & activation prompt dispatched to user.",
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to dispatch wake signal";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function GET() {
  try {
    const actor = await requireAuth();
    await connectToDatabase();
    const u = await User.findById(actor.userId).select("desktopWakeRequestedAt").lean();
    const reqAt = (u as any)?.desktopWakeRequestedAt
      ? new Date((u as any).desktopWakeRequestedAt).getTime()
      : 0;
    const active = reqAt > 0 && Date.now() - reqAt < 5 * 60 * 1000;
    return NextResponse.json({ wakeRequested: active });
  } catch {
    return NextResponse.json({ wakeRequested: false });
  }
}
