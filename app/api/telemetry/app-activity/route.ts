import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import { requireAuth } from "@/lib/auth";
import AppActivityLog from "@/models/AppActivityLog";

interface IncomingEntry {
  appName: string;
  windowTitle: string;
  activeSeconds: number;
  idleSeconds: number;
}

export async function POST(req: Request) {
  try {
    const actor = await requireAuth();
    const body = await req.json();
    await connectToDatabase();

    const now = new Date();
    const dateStr =
      body.clientDate && /^\d{4}-\d{2}-\d{2}$/.test(body.clientDate)
        ? body.clientDate
        : now.toISOString().slice(0, 10);

    const entries: IncomingEntry[] = Array.isArray(body.entries) ? body.entries : [];
    const currentApp = body.currentApp;

    let log = await AppActivityLog.findOne({ userId: actor.userId, date: dateStr });
    if (!log) {
      log = new AppActivityLog({
        userId: actor.userId,
        date: dateStr,
        items: [],
      });
    }

    if (typeof body.screenCount === "number" && body.screenCount > 0) {
      log.screenCount = Math.min(Math.round(body.screenCount), 10);
    }

    if (currentApp && currentApp.appName) {
      log.currentApp = {
        appName: String(currentApp.appName).slice(0, 100),
        windowTitle: String(currentApp.windowTitle || "").slice(0, 220),
        isIdle: Boolean(currentApp.isIdle),
        updatedAt: now,
      };
    }

    const itemMap = new Map(log.items.map((item) => [item.key, item]));

    for (const entry of entries) {
      const appName = String(entry.appName || "Desktop").trim().slice(0, 100);
      const windowTitle = String(entry.windowTitle || appName).trim().slice(0, 220);
      const activeSec = Math.min(Math.max(Math.round(entry.activeSeconds || 0), 0), 600);
      const idleSec = Math.min(Math.max(Math.round(entry.idleSeconds || 0), 0), 600);
      if (activeSec === 0 && idleSec === 0) continue;

      const key = `${appName}::${windowTitle}`.slice(0, 260);
      const existing = itemMap.get(key);
      if (existing) {
        existing.activeSeconds += activeSec;
        existing.idleSeconds += idleSec;
        existing.lastSeenAt = now;
      } else {
        const newItem = {
          key,
          appName,
          windowTitle,
          activeSeconds: activeSec,
          idleSeconds: idleSec,
          lastSeenAt: now,
        };
        log.items.push(newItem);
        itemMap.set(key, newItem);
      }
    }

    // Keep items sorted by most active time and cap at top 150 entries/day
    log.items.sort((a, b) => b.activeSeconds + b.idleSeconds - (a.activeSeconds + a.idleSeconds));
    if (log.items.length > 150) {
      log.items = log.items.slice(0, 150);
    }

    await log.save();
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Error recording app activity";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function GET(req: Request) {
  try {
    const actor = await requireAuth();
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get("userId") || actor.userId;
    const date = searchParams.get("date") || new Date().toISOString().slice(0, 10);

    if (actor.role !== "admin" && actor.role !== "manager" && actor.userId !== userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    await connectToDatabase();
    const log = await AppActivityLog.findOne({ userId, date }).lean();

    const lastAppPulse = log?.currentApp?.updatedAt ? new Date(log.currentApp.updatedAt).getTime() : 0;
    const desktopAppConnected = lastAppPulse > 0 && Date.now() - lastAppPulse < 120 * 1000;

    return NextResponse.json({
      date,
      desktopAppConnected,
      screenCount: log?.screenCount || 1,
      currentApp: log?.currentApp || null,
      items: log?.items || [],
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Error fetching app activity";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
