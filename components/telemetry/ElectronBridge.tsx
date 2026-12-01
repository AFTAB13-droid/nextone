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

  // App/Tab buffer
  const appBufferRef = useRef<
    Map<string, { appName: string; windowTitle: string; activeSeconds: number; idleSeconds: number }>
  >(new Map());
  const latestAppRef = useRef<{ appName: string; windowTitle: string; isIdle: boolean } | null>(null);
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

    // Send immediate initial desktop presence sync so Admin sees "Desktop App Connected" right away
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
      latestAppRef.current = { appName: cleanApp, windowTitle: cleanTitle, isIdle };

      const existing = appBufferRef.current.get(key) || {
        appName: cleanApp,
        windowTitle: cleanTitle,
        activeSeconds: 0,
        idleSeconds: 0,
      };
      if (isIdle) {
        existing.idleSeconds += elapsedSeconds || 5;
      } else {
        existing.activeSeconds += elapsedSeconds || 5;
      }
      appBufferRef.current.set(key, existing);
    });

    const flushAppActivity = async () => {
      const entries = Array.from(appBufferRef.current.values());
      if (entries.length === 0 && !latestAppRef.current) return;
      appBufferRef.current.clear();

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

    return () => {
      unsubTick();
      clearInterval(appFlushTimer);
      clearInterval(signalTimer);
      flushAppActivity();
      cleanupStream();
    };
  }, [uid, user.name, user.role]);

  return null;
}

export default ElectronBridge;
