"use client";

import React, { useEffect, useRef, useCallback } from "react";
import { usePathname } from "next/navigation";
import { AuthSession } from "@/lib/types";

interface AmbientTrackerProps {
  user: AuthSession;
}

const IDLE_THRESHOLD_MS = 3 * 60 * 1000; // 3 minutes without input = idle
const FLUSH_INTERVAL_MS = 90 * 1000; // Flush every 90s to balance accuracy & Vercel invocations
const TICK_INTERVAL_MS = 5 * 1000; // Local 5s tick (0 network cost)

export function AmbientTracker({ user }: AmbientTrackerProps) {
  const pathname = usePathname();
  const pathnameRef = useRef<string>(pathname || "");
  const stateRef = useRef<"active" | "idle" | "background">("active");

  const lastTickRef = useRef<number>(Date.now());
  const lastInputRef = useRef<number>(Date.now());
  const throttleRef = useRef<number>(0);

  // Local second accumulators
  const activeAccRef = useRef<number>(0);
  const idleAccRef = useRef<number>(0);
  const bgAccRef = useRef<number>(0);

  const uid = user?.userId || (user as any)?._id?.toString() || (user as any)?._id || "";

  const getDeviceInfo = useCallback(() => {
    if (typeof window === "undefined") return {};
    const ua = navigator.userAgent;
    let os = "Desktop";
    if (ua.includes("Win")) os = "Windows";
    else if (ua.includes("Mac")) os = "macOS";
    else if (ua.includes("Linux")) os = "Linux";
    else if (ua.includes("Android")) os = "Android";
    else if (ua.includes("iPhone") || ua.includes("iPad")) os = "iOS";

    let browser = "Browser";
    if (ua.includes("Chrome") && !ua.includes("Edg")) browser = "Chrome";
    else if (ua.includes("Edg")) browser = "Edge";
    else if (ua.includes("Firefox")) browser = "Firefox";
    else if (ua.includes("Safari") && !ua.includes("Chrome")) browser = "Safari";

    const screenResolution = `${window.screen.width}x${window.screen.height}`;
    return { os, browser, screenResolution };
  }, []);

  const getLocalDateAndHour = () => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return {
      clientDate: `${year}-${month}-${day}`,
      clientHour: d.getHours(),
    };
  };

  const accumulateSinceLastTick = useCallback(() => {
    const now = Date.now();
    const elapsedSec = Math.min(Math.max(Math.round((now - lastTickRef.current) / 1000), 0), 600);
    lastTickRef.current = now;

    if (elapsedSec <= 0) return;

    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      stateRef.current = "background";
      bgAccRef.current += elapsedSec;
    } else if (now - lastInputRef.current < IDLE_THRESHOLD_MS) {
      stateRef.current = "active";
      activeAccRef.current += elapsedSec;
    } else {
      stateRef.current = "idle";
      idleAccRef.current += elapsedSec;
    }
  }, []);

  const flushHeartbeat = useCallback(
    async (options?: {
      forcedState?: "active" | "idle" | "background";
      pathOverride?: string;
      isLeave?: boolean;
      useBeacon?: boolean;
      minInitialPulse?: boolean;
    }) => {
      if (!uid || typeof window === "undefined") return;

      accumulateSinceLastTick();

      let activeDelta = activeAccRef.current;
      const idleDelta = idleAccRef.current;
      const backgroundDelta = bgAccRef.current;

      if (options?.minInitialPulse && activeDelta === 0 && idleDelta === 0 && backgroundDelta === 0) {
        activeDelta = 2;
      }

      const totalDelta = activeDelta + idleDelta + backgroundDelta;
      if (totalDelta === 0 && !options?.isLeave && !options?.forcedState) return;

      // Reset accumulators before async call so double-flushes never double-count
      activeAccRef.current = 0;
      idleAccRef.current = 0;
      bgAccRef.current = 0;

      const { clientDate, clientHour } = getLocalDateAndHour();
      const currentState = options?.forcedState || stateRef.current;
      const currentPath = options?.pathOverride || pathnameRef.current || window.location.pathname;
      const deviceInfo = getDeviceInfo();

      const bodyPayload = {
        userId: uid,
        action: options?.isLeave ? "leave" : undefined,
        state: currentState,
        activeDelta,
        idleDelta,
        backgroundDelta,
        currentPath,
        deviceInfo,
        clientDate,
        clientHour,
      };

      if (options?.useBeacon && typeof navigator !== "undefined" && navigator.sendBeacon) {
        const blob = new Blob([JSON.stringify(bodyPayload)], { type: "application/json" });
        navigator.sendBeacon("/api/telemetry/heartbeat", blob);
        return;
      }

      try {
        await fetch("/api/telemetry/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          keepalive: true,
          body: JSON.stringify(bodyPayload),
        });
      } catch {
        // Restore deltas if network failed silently
        activeAccRef.current += activeDelta;
        idleAccRef.current += idleDelta;
        bgAccRef.current += backgroundDelta;
      }
    },
    [uid, accumulateSinceLastTick, getDeviceInfo]
  );

  // Flush accumulated seconds for previous route before switching to new pathname
  useEffect(() => {
    const prevPath = pathnameRef.current;
    if (pathname && prevPath && pathname !== prevPath) {
      flushHeartbeat({ pathOverride: prevPath });
    }
    pathnameRef.current = pathname || "";
  }, [pathname, flushHeartbeat]);

  useEffect(() => {
    if (!uid) return;
    // When running inside Nexton Desktop App (Electron), ElectronBridge handles OS-wide PC active/idle tracking
    if (typeof window !== "undefined" && (window as any).nextonDesktop?.isElectron) return;

    lastTickRef.current = Date.now();
    lastInputRef.current = Date.now();

    const handleUserInput = () => {
      const now = Date.now();
      if (now - throttleRef.current < 2000) return;
      throttleRef.current = now;

      // If transitioning from idle back to active, bank idle seconds first
      if (stateRef.current === "idle" && document.visibilityState === "visible") {
        accumulateSinceLastTick();
        stateRef.current = "active";
        lastInputRef.current = now;
        flushHeartbeat({ forcedState: "active" });
        return;
      }

      lastInputRef.current = now;
      if (document.visibilityState === "visible") {
        stateRef.current = "active";
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        // Bank active/idle seconds accrued before hiding, then switch to background
        accumulateSinceLastTick();
        stateRef.current = "background";
        flushHeartbeat({ forcedState: "background" });
      } else {
        // Bank background seconds accrued while hidden, then resume active/idle
        accumulateSinceLastTick();
        const isStillActive = Date.now() - lastInputRef.current < IDLE_THRESHOLD_MS;
        const nextState = isStillActive ? "active" : "idle";
        stateRef.current = nextState;
        flushHeartbeat({ forcedState: nextState });
      }
    };

    const handleWindowFocus = () => {
      lastInputRef.current = Date.now();
      if (stateRef.current !== "active") {
        accumulateSinceLastTick();
        stateRef.current = "active";
        flushHeartbeat({ forcedState: "active" });
      }
    };

    const handleBeforeUnload = () => {
      flushHeartbeat({ isLeave: true, useBeacon: true });
    };

    const events = ["mousemove", "keydown", "click", "scroll", "touchstart"];
    events.forEach((evt) => window.addEventListener(evt, handleUserInput, { passive: true }));
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleWindowFocus);
    window.addEventListener("beforeunload", handleBeforeUnload);

    // Initial presence ping on mount
    flushHeartbeat({ forcedState: "active", minInitialPulse: true });

    // Local 5-second accuracy tick
    const tickTimer = setInterval(() => {
      accumulateSinceLastTick();
    }, TICK_INTERVAL_MS);

    // Periodic server flush every 90 seconds
    const flushTimer = setInterval(() => {
      flushHeartbeat();
    }, FLUSH_INTERVAL_MS);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, handleUserInput));
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleWindowFocus);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      clearInterval(tickTimer);
      clearInterval(flushTimer);
      // Flush remaining seconds when PortalShell unmounts across page transitions
      flushHeartbeat({ useBeacon: true });
    };
  }, [uid, accumulateSinceLastTick, flushHeartbeat]);

  return null;
}

export default AmbientTracker;
