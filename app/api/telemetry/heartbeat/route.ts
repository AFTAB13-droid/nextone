import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { TelemetryService } from "@/services/telemetryService";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    let targetUserId = "";

    try {
      const actor = await requireAuth();
      targetUserId = actor.userId;
    } catch {
      if (body.userId) {
        targetUserId = body.userId;
      }
    }

    if (!targetUserId) {
      return NextResponse.json({ success: false, ignored: true, reason: "No user identified" }, { status: 200 });
    }

    const hasDeltas =
      (typeof body.activeDelta === "number" && body.activeDelta > 0) ||
      (typeof body.idleDelta === "number" && body.idleDelta > 0) ||
      (typeof body.backgroundDelta === "number" && body.backgroundDelta > 0);

    if (body.action === "leave") {
      if (hasDeltas) {
        await TelemetryService.recordHeartbeat(targetUserId, {
          state: body.state || "active",
          activeDelta: body.activeDelta || 0,
          idleDelta: body.idleDelta || 0,
          backgroundDelta: body.backgroundDelta || 0,
          currentPath: body.currentPath || "",
          deviceInfo: body.deviceInfo || {},
          clientDate: body.clientDate,
          clientHour: body.clientHour,
        });
      }
      await TelemetryService.recordLeave(targetUserId);
      return NextResponse.json({ success: true, status: "offline" });
    }

    const payload = {
      state: body.state || "active",
      durationSeconds: body.durationSeconds,
      activeDelta: body.activeDelta,
      idleDelta: body.idleDelta,
      backgroundDelta: body.backgroundDelta,
      currentPath: body.currentPath || "",
      deviceInfo: body.deviceInfo || {},
      clientDate: body.clientDate,
      clientHour: body.clientHour,
    };

    const record = await TelemetryService.recordHeartbeat(targetUserId, payload);
    return NextResponse.json({ success: true, record });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Error recording heartbeat";
    return NextResponse.json({ success: false, ignored: true, error: message }, { status: 200 });
  }
}
