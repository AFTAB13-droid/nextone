import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { TelemetryService } from "@/services/telemetryService";

export async function GET(
  req: Request,
  { params }: { params: { userId: string } }
) {
  try {
    const actor = await requireAuth();
    const { userId } = params;

    if (actor.role !== "admin" && actor.role !== "manager" && actor.userId !== userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const range = searchParams.get("range") || "this_month";
    const startDate = searchParams.get("startDate") || undefined;
    const endDate = searchParams.get("endDate") || undefined;
    const clientDate = searchParams.get("clientDate") || undefined;

    const data = await TelemetryService.getUserTelemetry(userId, range, startDate, endDate, clientDate);
    return NextResponse.json(data);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Error fetching telemetry";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
