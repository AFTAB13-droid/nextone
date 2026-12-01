import connectToDatabase from "@/lib/mongodb";
import UserDailyTelemetry from "@/models/UserDailyTelemetry";
import User from "@/models/User";
import { IUserDailyTelemetry, ITelemetrySummary } from "@/lib/types";

export interface HeartbeatPayload {
  state?: "active" | "idle" | "background";
  durationSeconds?: number;
  activeDelta?: number;
  idleDelta?: number;
  backgroundDelta?: number;
  currentPath?: string;
  clientDate?: string;
  clientHour?: number;
  deviceInfo?: {
    os?: string;
    browser?: string;
    screenResolution?: string;
    ip?: string;
  };
}

export class TelemetryService {
  /**
   * Records a periodic ambient heartbeat pulse from the client portal
   */
  static async recordHeartbeat(userId: string, payload: HeartbeatPayload) {
    await connectToDatabase();

    const now = new Date();
    // Use client's local date if valid YYYY-MM-DD, otherwise fallback to UTC
    const dateStr =
      payload.clientDate && /^\d{4}-\d{2}-\d{2}$/.test(payload.clientDate)
        ? payload.clientDate
        : now.toISOString().slice(0, 10);

    // Use client's local hour (0-23) if valid, otherwise server hour
    const currentHour =
      typeof payload.clientHour === "number" &&
      Number.isInteger(payload.clientHour) &&
      payload.clientHour >= 0 &&
      payload.clientHour <= 23
        ? payload.clientHour.toString()
        : now.getHours().toString();

    let activeDelta = 0;
    let idleDelta = 0;
    let backgroundDelta = 0;

    if (
      typeof payload.activeDelta === "number" ||
      typeof payload.idleDelta === "number" ||
      typeof payload.backgroundDelta === "number"
    ) {
      activeDelta = Math.min(Math.max(Math.round(payload.activeDelta || 0), 0), 600);
      idleDelta = Math.min(Math.max(Math.round(payload.idleDelta || 0), 0), 600);
      backgroundDelta = Math.min(Math.max(Math.round(payload.backgroundDelta || 0), 0), 600);
    } else {
      // Legacy fallback
      const delta = Math.min(Math.max(Math.round(payload.durationSeconds || 60), 1), 600);
      if (payload.state === "idle") {
        idleDelta = delta;
      } else if (payload.state === "background") {
        backgroundDelta = delta;
      } else {
        activeDelta = delta;
      }
    }

    const totalDelta = activeDelta + idleDelta + backgroundDelta;
    const incQuery: Record<string, number> = {};
    const setQuery: Record<string, unknown> = {
      lastSeenAt: now,
    };

    if (payload.deviceInfo) {
      if (payload.deviceInfo.os) setQuery["deviceInfo.os"] = payload.deviceInfo.os;
      if (payload.deviceInfo.browser) setQuery["deviceInfo.browser"] = payload.deviceInfo.browser;
      if (payload.deviceInfo.screenResolution) {
        setQuery["deviceInfo.screenResolution"] = payload.deviceInfo.screenResolution;
      }
      if (payload.deviceInfo.ip) setQuery["deviceInfo.ip"] = payload.deviceInfo.ip;
    }

    if (activeDelta > 0) {
      incQuery.activeSeconds = activeDelta;
      incQuery[`hourlyBlocks.${currentHour}`] = activeDelta;
    }
    if (idleDelta > 0) {
      incQuery.idleSeconds = idleDelta;
    }
    if (backgroundDelta > 0) {
      incQuery.backgroundSeconds = backgroundDelta;
    }
    if (totalDelta > 0) {
      incQuery.totalSeconds = totalDelta;
    }

    // Per-page/tab breakdown inside Nexton
    if (payload.currentPath && (activeDelta > 0 || idleDelta > 0)) {
      const cleanPath = payload.currentPath.split("?")[0] || "/";
      const safeKey = cleanPath.replace(/[^a-zA-Z0-9_-]/g, "_");
      if (activeDelta > 0) {
        incQuery[`pathBreakdown.${safeKey}.activeSeconds`] = activeDelta;
      }
      if (idleDelta > 0) {
        incQuery[`pathBreakdown.${safeKey}.idleSeconds`] = idleDelta;
      }
      setQuery[`pathBreakdown.${safeKey}.path`] = cleanPath;
      setQuery[`pathBreakdown.${safeKey}.lastVisitedAt`] = now;
    }

    const updateOps: Record<string, unknown> = {
      $setOnInsert: {
        firstSeenAt: now,
        hourlyBlocks: {},
        pathBreakdown: {},
      },
      $set: setQuery,
    };
    if (Object.keys(incQuery).length > 0) {
      updateOps.$inc = incQuery;
    }

    // 1. Upsert today's telemetry record
    const telemetry = await UserDailyTelemetry.findOneAndUpdate(
      { userId, date: dateStr },
      updateOps,
      { upsert: true, new: true }
    );

    // 2. Evaluate Day Status based on accumulated active seconds
    let calculatedStatus = "active";
    const totalActive = telemetry.activeSeconds || 0;
    if (totalActive >= 30600) {
      calculatedStatus = "overtime";
    } else if (totalActive >= 25200) {
      calculatedStatus = "full_day";
    } else if (totalActive >= 14400) {
      calculatedStatus = "half_day";
    } else if (totalActive >= 7200) {
      calculatedStatus = "short_day";
    }

    if (telemetry.dayStatus !== calculatedStatus) {
      telemetry.dayStatus = calculatedStatus as any;
      await telemetry.save();
    }

    // 3. Update User live presence in User collection
    const inferredState =
      payload.state ||
      (activeDelta > 0 ? "active" : idleDelta > 0 ? "idle" : "background");
    const liveStatus = inferredState === "background" ? "idle" : inferredState;
    const deviceString = `${payload.deviceInfo?.os || ""} • ${payload.deviceInfo?.browser || ""}`.trim();

    await User.findByIdAndUpdate(userId, {
      $set: {
        lastActiveAt: now,
        currentStatus: liveStatus,
        currentPath: payload.currentPath || "",
        ...(deviceString ? { currentDevice: deviceString } : {}),
      },
    });

    return telemetry;
  }

  /**
   * Records tab unload or browser window leave beacon
   */
  static async recordLeave(userId: string) {
    await connectToDatabase();
    await User.findByIdAndUpdate(userId, {
      $set: {
        lastActiveAt: new Date(),
        currentStatus: "offline",
      },
    });
  }

  /**
   * Retrieves user telemetry for a specific date range (Today, Week, Month, or Custom)
   */
  static async getUserTelemetry(
    userId: string,
    range: string = "this_month",
    customStart?: string,
    customEnd?: string,
    clientDate?: string
  ) {
    await connectToDatabase();

    const user = await User.findById(userId).select(
      "name email role department designation currentStatus lastActiveAt currentPath currentDevice fcmTokens"
    );
    if (!user) {
      throw new Error("User not found");
    }

    const now = new Date();
    const todayLocalStr =
      clientDate && /^\d{4}-\d{2}-\d{2}$/.test(clientDate)
        ? clientDate
        : now.toISOString().slice(0, 10);

    const [yNum, mNum, dNum] = todayLocalStr.split("-").map(Number);
    const localAnchor = new Date(yNum, mNum - 1, dNum);

    const fmtDate = (dt: Date) => {
      const yy = dt.getFullYear();
      const mm = String(dt.getMonth() + 1).padStart(2, "0");
      const dd = String(dt.getDate()).padStart(2, "0");
      return `${yy}-${mm}-${dd}`;
    };

    let startDateStr = "";
    let endDateStr = todayLocalStr;

    if (range === "today") {
      startDateStr = endDateStr;
    } else if (range === "yesterday") {
      const y = new Date(localAnchor);
      y.setDate(y.getDate() - 1);
      startDateStr = fmtDate(y);
      endDateStr = startDateStr;
    } else if (range === "this_week") {
      const d = new Date(localAnchor);
      const day = d.getDay();
      const diff = d.getDate() - day + (day === 0 ? -6 : 1);
      const monday = new Date(d.setDate(diff));
      startDateStr = fmtDate(monday);
    } else if (range === "last_month") {
      const firstDayPrevMonth = new Date(yNum, mNum - 2, 1);
      const lastDayPrevMonth = new Date(yNum, mNum - 1, 0);
      startDateStr = fmtDate(firstDayPrevMonth);
      endDateStr = fmtDate(lastDayPrevMonth);
    } else if (range === "custom" && customStart && customEnd) {
      startDateStr = customStart;
      endDateStr = customEnd;
    } else {
      // Default: this_month
      const firstDayThisMonth = new Date(yNum, mNum - 1, 1);
      startDateStr = fmtDate(firstDayThisMonth);
    }

    // Query daily records in date range
    const logs = await UserDailyTelemetry.find({
      userId,
      date: { $gte: startDateStr, $lte: endDateStr },
    }).sort({ date: -1 });

    // Aggregate period metrics
    let totalActiveSec = 0;
    let totalIdleSec = 0;
    let totalBackgroundSec = 0;
    let totalWorkedDays = 0;

    for (const log of logs) {
      totalActiveSec += log.activeSeconds || 0;
      totalIdleSec += log.idleSeconds || 0;
      totalBackgroundSec += log.backgroundSeconds || 0;
      if ((log.activeSeconds || 0) >= 60) {
        totalWorkedDays += 1;
      }
    }

    const avgDailyActive = totalWorkedDays > 0 ? Math.round(totalActiveSec / totalWorkedDays) : 0;
    const totalScreenSec = totalActiveSec + totalIdleSec;
    const productivityScore =
      totalScreenSec > 0 ? Math.min(Math.round((totalActiveSec / totalScreenSec) * 100), 100) : 0;

    // Check if user is currently active (lastActiveAt within last 4 minutes)
    let liveStatus: "active" | "idle" | "offline" = "offline";
    if (user.lastActiveAt) {
      const diffMinutes = (Date.now() - new Date(user.lastActiveAt).getTime()) / (1000 * 60);
      if (diffMinutes <= 4) {
        liveStatus = user.currentStatus === "idle" ? "idle" : "active";
      } else if (diffMinutes <= 15) {
        liveStatus = "idle";
      } else {
        liveStatus = "offline";
      }
    }

    const summary: ITelemetrySummary = {
      totalActiveSeconds: totalActiveSec,
      totalIdleSeconds: totalIdleSec,
      totalBackgroundSeconds: totalBackgroundSec,
      totalDaysWorked: totalWorkedDays,
      avgDailyActiveSeconds: avgDailyActive,
      productivityScore,
      currentLiveStatus: {
        status: liveStatus,
        lastActiveAt: user.lastActiveAt,
        currentPath: user.currentPath,
        deviceInfo: user.currentDevice,
      },
    };

    return {
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        designation: user.designation,
        fcmTokensCount: user.fcmTokens?.length || 0,
      },
      range: {
        type: range,
        startDate: startDateStr,
        endDate: endDateStr,
      },
      summary,
      logs,
    };
  }
}
