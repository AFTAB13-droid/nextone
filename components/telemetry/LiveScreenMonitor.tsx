"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Monitor,
  Video,
  Square,
  Camera,
  Loader2,
  AlertCircle,
  AppWindow,
  Clock,
  RefreshCw,
} from "lucide-react";

interface AppActivityItem {
  key: string;
  appName: string;
  windowTitle: string;
  activeSeconds: number;
  idleSeconds: number;
  lastSeenAt: string;
}

interface CurrentAppInfo {
  appName: string;
  windowTitle: string;
  isIdle: boolean;
  updatedAt: string;
}

interface LiveScreenMonitorProps {
  userId: string;
  userName: string;
  selectedDate: string;
}

export function LiveScreenMonitor({ userId, userName, selectedDate }: LiveScreenMonitorProps) {
  const [streamStatus, setStreamStatus] = useState<"idle" | "connecting" | "live" | "timeout" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const pollRef = useRef<NodeJS.Timeout | null>(null);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);
  const addedEmployeeIceRef = useRef<number>(0);

  // Apps & Tabs state
  const [desktopAppConnected, setDesktopAppConnected] = useState(false);
  const [screenCount, setScreenCount] = useState(1);
  const [selectedScreenIndex, setSelectedScreenIndex] = useState(0);
  const [currentApp, setCurrentApp] = useState<CurrentAppInfo | null>(null);
  const [appItems, setAppItems] = useState<AppActivityItem[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);

  const formatSeconds = (sec: number = 0): string => {
    if (sec <= 0) return "0m";
    if (sec < 60) return `${sec}s`;
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    if (h === 0) return `${m}m`;
    return `${h}h ${m}m`;
  };

  const fetchAppActivity = useCallback(async () => {
    setLoadingApps(true);
    try {
      const res = await fetch(
        `/api/telemetry/app-activity?userId=${userId}&date=${selectedDate}`
      );
      if (res.ok) {
        const data = await res.json();
        setDesktopAppConnected(Boolean(data.desktopAppConnected));
        setScreenCount(data.screenCount || 1);
        setCurrentApp(data.currentApp || null);
        setAppItems(data.items || []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingApps(false);
    }
  }, [userId, selectedDate]);

  useEffect(() => {
    fetchAppActivity();
    const timer = setInterval(fetchAppActivity, 15000);
    return () => clearInterval(timer);
  }, [fetchAppActivity]);

  const stopStream = useCallback(async () => {
    if (pollRef.current) clearInterval(pollRef.current);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    pollRef.current = null;
    timeoutRef.current = null;

    const sid = sessionIdRef.current;
    sessionIdRef.current = null;
    addedEmployeeIceRef.current = 0;

    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {}
      pcRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setStreamStatus("idle");

    if (sid) {
      fetch("/api/telemetry/screen-signal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stop", sessionId: sid }),
      }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    return () => {
      stopStream();
    };
  }, [stopStream]);

  const startLiveStream = async (overrideScreenIndex?: number) => {
    await stopStream();
    setStreamStatus("connecting");
    setErrorMsg(null);

    const screenIdx = typeof overrideScreenIndex === "number" ? overrideScreenIndex : selectedScreenIndex;
    const sessionId = `scr_${userId}_${Date.now()}`;
    sessionIdRef.current = sessionId;
    addedEmployeeIceRef.current = 0;

    try {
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

      pc.addTransceiver("video", { direction: "recvonly" });

      pc.ontrack = (evt) => {
        if (videoRef.current && evt.streams[0]) {
          videoRef.current.srcObject = evt.streams[0];
          setStreamStatus("live");
          if (timeoutRef.current) clearTimeout(timeoutRef.current);
        }
      };

      pc.onicecandidate = (evt) => {
        if (evt.candidate && sessionIdRef.current === sessionId) {
          fetch("/api/telemetry/screen-signal", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "ice",
              sessionId,
              senderRole: "admin",
              candidate: evt.candidate.toJSON(),
            }),
          }).catch(() => {});
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
          setErrorMsg("Live stream connection dropped.");
          stopStream();
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const res = await fetch("/api/telemetry/screen-signal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "request",
          sessionId,
          targetUserId: userId,
          screenIndex: screenIdx,
          offer: pc.localDescription,
        }),
      });

      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || "Failed to request live screen");
      }

      // Timeout after 25s if employee desktop app doesn't answer
      timeoutRef.current = setTimeout(() => {
        if (sessionIdRef.current === sessionId) {
          setStreamStatus("timeout");
          setErrorMsg(
            "Desktop App did not respond. Make sure the employee is signed into the Nexton Desktop App on their PC."
          );
        }
      }, 25000);

      // Poll for answer & employee ICE candidates
      let answerApplied = false;
      pollRef.current = setInterval(async () => {
        if (sessionIdRef.current !== sessionId) return;
        try {
          const sRes = await fetch(`/api/telemetry/screen-signal?sessionId=${sessionId}`);
          if (!sRes.ok) return;
          const { signal } = await sRes.json();
          if (!signal || signal.status === "stopped") {
            stopStream();
            return;
          }

          if (!answerApplied && signal.answer && pc.signalingState === "have-local-offer") {
            answerApplied = true;
            const ansDesc = JSON.parse(signal.answer);
            await pc.setRemoteDescription(new RTCSessionDescription(ansDesc));
          }

          if (answerApplied && Array.isArray(signal.employeeIceCandidates)) {
            for (let i = addedEmployeeIceRef.current; i < signal.employeeIceCandidates.length; i++) {
              try {
                await pc.addIceCandidate(
                  new RTCIceCandidate(JSON.parse(signal.employeeIceCandidates[i]))
                );
              } catch {}
            }
            addedEmployeeIceRef.current = signal.employeeIceCandidates.length;
          }
        } catch {}
      }, 2000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to initialize live view";
      setErrorMsg(msg);
      setStreamStatus("error");
    }
  };

  const handleSaveSnapshot = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    const link = document.createElement("a");
    link.href = dataUrl;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    link.download = `Nexton_Screen_${userName.replace(/\s+/g, "_")}_${stamp}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* 1. Live Screen View Console (P2P WebRTC — Zero Storage) */}
      <div className="rounded-3xl bg-slate-900 border border-slate-800 text-white p-5 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              <Monitor className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-black tracking-tight">Live Screen Monitor (P2P)</h3>
                <span
                  className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${
                    desktopAppConnected
                      ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                      : "bg-slate-700 text-slate-300 border-slate-600"
                  }`}
                >
                  {desktopAppConnected ? "Desktop App Connected" : "Desktop App Offline"}
                </span>
                {streamStatus === "live" && (
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse">
                    LIVE
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400">
                Direct peer-to-peer screen feed from {userName}&apos;s Desktop App. Zero cloud storage used.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {screenCount > 1 && (
              <select
                value={selectedScreenIndex}
                onChange={(e) => {
                  const nextIdx = Number(e.target.value);
                  setSelectedScreenIndex(nextIdx);
                  if (streamStatus === "live" || streamStatus === "connecting") {
                    startLiveStream(nextIdx);
                  }
                }}
                className="px-2.5 py-2 rounded-xl bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200 focus:outline-none"
                title="Switch Monitor"
              >
                {Array.from({ length: screenCount }).map((_, idx) => (
                  <option key={idx} value={idx}>
                    Screen {idx + 1}
                  </option>
                ))}
              </select>
            )}

            {streamStatus === "live" && (
              <button
                onClick={handleSaveSnapshot}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm"
                title="Download current frame as PNG to your computer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Save Snapshot</span>
              </button>
            )}

            {streamStatus === "idle" || streamStatus === "timeout" || streamStatus === "error" ? (
              <button
                onClick={() => startLiveStream()}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-md"
              >
                <Video className="w-3.5 h-3.5" />
                <span>Watch Live Screen</span>
              </button>
            ) : (
              <button
                onClick={stopStream}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-md"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop Stream</span>
              </button>
            )}
          </div>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {(streamStatus === "connecting" || streamStatus === "live") && (
          <div className="relative rounded-2xl overflow-hidden bg-black border border-slate-800 aspect-video flex items-center justify-center">
            {streamStatus === "connecting" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-300 text-xs z-10 bg-slate-950/80">
                <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
                <span>Connecting P2P stream to {userName}&apos;s Desktop App...</span>
              </div>
            )}
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-contain"
            />
          </div>
        )}
      </div>

      {/* 2. Desktop Apps & Browser Tabs Used Today */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <AppWindow className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-black text-slate-900 tracking-tight">
                Desktop Apps &amp; Browser Tabs ({selectedDate})
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Active and idle time per application/tab tracked by Nexton Desktop App
            </p>
          </div>

          <div className="flex items-center gap-2">
            {currentApp && currentApp.appName && (
              <span
                className={`text-[11px] font-bold px-3 py-1 rounded-full border flex items-center gap-1.5 ${
                  currentApp.isIdle
                    ? "bg-amber-50 text-amber-700 border-amber-200"
                    : "bg-emerald-50 text-emerald-700 border-emerald-200"
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    currentApp.isIdle ? "bg-amber-500" : "bg-emerald-500 animate-pulse"
                  }`}
                />
                <span className="truncate max-w-[240px]">
                  Now: {currentApp.appName} — {currentApp.windowTitle}
                </span>
              </span>
            )}
            <button
              onClick={fetchAppActivity}
              className="p-2 rounded-xl bg-slate-100 hover:bg-indigo-50 text-slate-600 hover:text-indigo-600 transition-colors"
              title="Refresh App & Tab Logs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingApps ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-100 text-[11px] font-black uppercase tracking-wider text-slate-500">
                <th className="py-3 px-5">Application</th>
                <th className="py-3 px-4">Window / Tab Title</th>
                <th className="py-3 px-4">Active Time</th>
                <th className="py-3 px-4">Idle Time</th>
                <th className="py-3 px-5 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {appItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400 font-medium">
                    No desktop app/tab logs recorded for {selectedDate} yet. (Requires Nexton Desktop App)
                  </td>
                </tr>
              ) : (
                appItems.map((item) => (
                  <tr key={item.key} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-5 font-bold text-slate-900 whitespace-nowrap">
                      {item.appName}
                    </td>
                    <td className="py-3 px-4 text-slate-600 max-w-xs truncate" title={item.windowTitle}>
                      {item.windowTitle}
                    </td>
                    <td className="py-3 px-4 font-mono font-bold text-emerald-700">
                      {formatSeconds(item.activeSeconds)}
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-amber-600">
                      {formatSeconds(item.idleSeconds)}
                    </td>
                    <td className="py-3 px-5 font-mono font-bold text-slate-800 text-right">
                      {formatSeconds(item.activeSeconds + item.idleSeconds)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default LiveScreenMonitor;
