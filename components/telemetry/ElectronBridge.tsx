"use client";

import React, { useEffect, useRef } from "react";
import { AuthSession } from "@/lib/types";

interface ElectronBridgeProps {
  user: AuthSession;
}

interface NextonDesktopAPI {
  isElectron: boolean;
  getScreenSourceId: () => Promise<string | null>;
  getScreenSources?: () => Promise<Array<{ id: string; name: string }>>;
  notify: (title: string, body: string) => void;
  setUser: (user: { userId: string; name: string; role: string }) => void;
  onAppTick: (
    cb: (data: { appName: string; windowTitle: string; isIdle: boolean; elapsedSeconds: number }) => void
  ) => () => void;
}

export function ElectronBridge({ user }: ElectronBridgeProps) {
  const uid = user?.userId || (user as any)?._id?.toString() || "";
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const addedAdminIceCountRef = useRef<number>(0);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifInitializedRef = useRef<boolean>(false);

  // App/Tab buffer & OS-wide active/idle second accumulators
  const appBufferRef = useRef<
    Map<string, { appName: string; windowTitle: string; activeSeconds: number; idleSeconds: number }>
  >(new Map());
  const latestAppRef = useRef<{ appName: string; windowTitle: string; isIdle: boolean } | null>(null);
  const osActiveAccRef = useRef<number>(0);
  const osIdleAccRef = useRef<number>(0);
  const screenCountRef = useRef<number>(1);

  const getLocalDate = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  useEffect(() => {
    if (typeof window === "undefined" || !uid) return;
    const desktop: NextonDesktopAPI | undefined = (window as any).nextonDesktop;
    if (!desktop || !desktop.isElectron) return;

    desktop.setUser({ userId: uid, name: user.name, role: user.role });

    // Detect connected monitors count & acknowledge any pending wake request
    desktop.getScreenSources?.().then((srcs) => {
      if (Array.isArray(srcs) && srcs.length > 0) {
        screenCountRef.current = srcs.length;
      }
    }).catch(() => {});

    fetch("/api/telemetry/wake-desktop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ action: "ack" }),
    }).catch(() => {});

    // Send immediate initial desktop presence + heartbeat so 24h chronograph & active time start immediately
    fetch("/api/telemetry/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        userId: uid,
        state: "active",
        activeDelta: 5,
        idleDelta: 0,
        backgroundDelta: 0,
        currentPath: "Desktop App",
        clientDate: getLocalDate(),
        clientHour: new Date().getHours(),
        deviceInfo: { os: "Windows Desktop", browser: "Nexton App" },
      }),
    }).catch(() => {});

    fetch("/api/telemetry/app-activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        entries: [],
        currentApp: { appName: "Nexton Desktop", windowTitle: "Workspace Active", isIdle: false },
        screenCount: screenCountRef.current,
        clientDate: getLocalDate(),
      }),
    }).catch(() => {});

    // 1. Listen to OS-level active app/window ticks from Electron main process
    const unsubTick = desktop.onAppTick(({ appName, windowTitle, isIdle, elapsedSeconds }) => {
      const cleanApp = appName || "Desktop";
      const cleanTitle = windowTitle || cleanApp;
      const key = `${cleanApp}::${cleanTitle}`;
      const sec = elapsedSeconds || 5;
      latestAppRef.current = { appName: cleanApp, windowTitle: cleanTitle, isIdle };

      if (isIdle) {
        osIdleAccRef.current += sec;
      } else {
        osActiveAccRef.current += sec;
      }

      const existing = appBufferRef.current.get(key) || {
        appName: cleanApp,
        windowTitle: cleanTitle,
        activeSeconds: 0,
        idleSeconds: 0,
      };
      if (isIdle) {
        existing.idleSeconds += sec;
      } else {
        existing.activeSeconds += sec;
      }
      appBufferRef.current.set(key, existing);
    });

    const flushAppActivity = async () => {
      const entries = Array.from(appBufferRef.current.values());
      const activeDelta = osActiveAccRef.current;
      const idleDelta = osIdleAccRef.current;

      if (entries.length === 0 && !latestAppRef.current && activeDelta === 0 && idleDelta === 0) return;

      appBufferRef.current.clear();
      osActiveAccRef.current = 0;
      osIdleAccRef.current = 0;

      // Flush OS-wide PC active/idle time to UserDailyTelemetry
      if (activeDelta > 0 || idleDelta > 0) {
        fetch("/api/telemetry/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          keepalive: true,
          body: JSON.stringify({
            userId: uid,
            state: activeDelta > 0 ? "active" : "idle",
            activeDelta,
            idleDelta,
            backgroundDelta: 0,
            currentPath: latestAppRef.current
              ? `${latestAppRef.current.appName}: ${latestAppRef.current.windowTitle}`.slice(0, 120)
              : "Desktop App",
            clientDate: getLocalDate(),
            clientHour: new Date().getHours(),
            deviceInfo: { os: "Windows Desktop", browser: "Nexton App" },
          }),
        }).catch(() => {
          osActiveAccRef.current += activeDelta;
          osIdleAccRef.current += idleDelta;
        });
      }

      try {
        await fetch("/api/telemetry/app-activity", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            entries,
            currentApp: latestAppRef.current,
            screenCount: screenCountRef.current,
            clientDate: getLocalDate(),
          }),
        });
      } catch {
        // Restore on network error
        entries.forEach((e) => {
          const key = `${e.appName}::${e.windowTitle}`;
          const cur = appBufferRef.current.get(key) || { ...e, activeSeconds: 0, idleSeconds: 0 };
          cur.activeSeconds += e.activeSeconds;
          cur.idleSeconds += e.idleSeconds;
          appBufferRef.current.set(key, cur);
        });
      }
    };

    const appFlushTimer = setInterval(flushAppActivity, 30000);

    // 2. WebRTC Screen Streaming Responder (Zero-Prompt via Electron desktopCapturer)
    const cleanupStream = () => {
      if (pcRef.current) {
        try {
          pcRef.current.close();
        } catch {}
        pcRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      activeSessionIdRef.current = null;
      addedAdminIceCountRef.current = 0;
    };

    const pollScreenSignal = async () => {
      try {
        const res = await fetch("/api/telemetry/screen-signal?mode=employee", {
          credentials: "include",
        });
        if (!res.ok) return;
        const { signal } = await res.json();

        if (!signal || signal.status === "stopped") {
          if (activeSessionIdRef.current) cleanupStream();
          return;
        }

        // New pending request from Admin
        if (signal.status === "pending" && signal.offer && activeSessionIdRef.current !== signal.sessionId) {
          cleanupStream();
          activeSessionIdRef.current = signal.sessionId;
          addedAdminIceCountRef.current = 0;

          let sourceId: string | null = null;
          if (desktop.getScreenSources) {
            const srcs = await desktop.getScreenSources();
            if (Array.isArray(srcs) && srcs.length > 0) {
              screenCountRef.current = srcs.length;
              const idx = Math.min(Math.max(signal.screenIndex || 0, 0), srcs.length - 1);
              sourceId = srcs[idx].id;
            }
          }
          if (!sourceId) {
            sourceId = await desktop.getScreenSourceId();
          }
          if (!sourceId) {
            cleanupStream();
            return;
          }

          const stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              mandatory: {
                chromeMediaSource: "desktop",
                chromeMediaSourceId: sourceId,
                maxWidth: 1280,
                maxHeight: 720,
                maxFrameRate: 12,
              },
            } as any,
          });
          streamRef.current = stream;

          const iceServers: RTCIceServer[] = [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: "stun:stun1.l.google.com:19302" },
            { urls: "stun:stun.cloudflare.com:3478" },
          ];
          if (process.env.NEXT_PUBLIC_TURN_URL) {
            iceServers.push({
              urls: process.env.NEXT_PUBLIC_TURN_URL,
              username: process.env.NEXT_PUBLIC_TURN_USERNAME || undefined,
              credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL || undefined,
            });
          }

          const pc = new RTCPeerConnection({ iceServers });
          pcRef.current = pc;

          stream.getTracks().forEach((track) => pc.addTrack(track, stream));

          pc.onicecandidate = (evt) => {
            if (evt.candidate) {
              fetch("/api/telemetry/screen-signal", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({
                  action: "ice",
                  sessionId: signal.sessionId,
                  senderRole: "employee",
                  candidate: evt.candidate.toJSON(),
                }),
              }).catch(() => {});
            }
          };

          pc.onconnectionstatechange = () => {
            if (pc.connectionState === "failed" || pc.connectionState === "closed") {
              cleanupStream();
            }
          };

          const offerDesc = JSON.parse(signal.offer);
          await pc.setRemoteDescription(new RTCSessionDescription(offerDesc));

          // Add any admin ICE candidates already queued
          if (Array.isArray(signal.adminIceCandidates)) {
            for (let i = 0; i < signal.adminIceCandidates.length; i++) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(JSON.parse(signal.adminIceCandidates[i])));
              } catch {}
            }
            addedAdminIceCountRef.current = signal.adminIceCandidates.length;
          }

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          await fetch("/api/telemetry/screen-signal", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({
              action: "answer",
              sessionId: signal.sessionId,
              answer: pc.localDescription,
            }),
          });
        } else if (
          activeSessionIdRef.current === signal.sessionId &&
          pcRef.current &&
          Array.isArray(signal.adminIceCandidates)
        ) {
          // Apply any new admin ICE candidates
          for (let i = addedAdminIceCountRef.current; i < signal.adminIceCandidates.length; i++) {
            try {
              await pcRef.current.addIceCandidate(
                new RTCIceCandidate(JSON.parse(signal.adminIceCandidates[i]))
              );
            } catch {}
          }
          addedAdminIceCountRef.current = signal.adminIceCandidates.length;
        }
      } catch {
        // Silent background poll
      }
    };

    const signalTimer = setInterval(pollScreenSignal, 4000);

    // 3. Native Desktop Notifications Poller (replaces browser FCM inside Electron)
    const pollNotifications = async () => {
      try {
        const res = await fetch("/api/notifications?limit=8", { credentials: "include" });
        if (!res.ok) return;
        const data = await res.json();
        const list: Array<{ _id: string; title: string; message: string; link?: string; type?: string; isRead: boolean }> =
          data.notifications || [];

        if (!notifInitializedRef.current) {
          list.forEach((n) => seenNotifIdsRef.current.add(n._id));
          notifInitializedRef.current = true;
          return;
        }

        let hasNew = false;
        for (const n of list) {
          if (!n.isRead && !seenNotifIdsRef.current.has(n._id)) {
            seenNotifIdsRef.current.add(n._id);
            hasNew = true;
            desktop.notify(n.title || "Nexton Alert", n.message || "");
            window.dispatchEvent(
              new CustomEvent("nextone-inapp-alert", {
                detail: { title: n.title, body: n.message, link: n.link, type: n.type || "general" },
              })
            );
          }
        }
        if (hasNew) {
          window.dispatchEvent(new Event("notifications-updated"));
        }
      } catch {
        // Silent background poll
      }
    };

    pollNotifications();
    const notifTimer = setInterval(pollNotifications, 10000);

    return () => {
      unsubTick();
      clearInterval(appFlushTimer);
      clearInterval(signalTimer);
      clearInterval(notifTimer);
      flushAppActivity();
      cleanupStream();
    };
  }, [uid, user.name, user.role]);

  return null;
}

export default ElectronBridge;
