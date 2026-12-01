"use client";

import React, { useEffect, useState } from "react";
import { Monitor, ExternalLink, X } from "lucide-react";

export function DesktopWakeBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    // Only show in regular web browsers, never inside the Electron Desktop App itself
    if ((window as any).nextonDesktop?.isElectron) return;

    const checkWake = async () => {
      try {
        if (window.location.search.includes("wakeDesktop=1")) {
          setVisible(true);
          return;
        }
        const res = await fetch("/api/telemetry/wake-desktop");
        if (res.ok) {
          const data = await res.json();
          if (data.wakeRequested) {
            setVisible(true);
          }
        }
      } catch {}
    };

    checkWake();
    const timer = setInterval(checkWake, 25000);
    return () => clearInterval(timer);
  }, []);

  const handleDismiss = async () => {
    setVisible(false);
    try {
      await fetch("/api/telemetry/wake-desktop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ack" }),
      });
    } catch {}
  };

  if (!visible) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in">
      <div className="w-full max-w-md bg-white rounded-3xl p-6 border border-indigo-200 shadow-2xl space-y-4 relative">
        <button
          onClick={handleDismiss}
          className="absolute top-4 right-4 p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          title="Dismiss"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0">
            <Monitor className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-black text-slate-900">Open Nexton Desktop App</h3>
            <p className="text-xs text-slate-500 font-medium">
              Administrator requested desktop app activation
            </p>
          </div>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80">
          You are currently viewing Nexton in a web browser. Please launch the installed{" "}
          <strong className="text-slate-900">Nexton Desktop App</strong> on your PC so your workspace
          features and live sync work properly.
        </p>

        <div className="flex items-center gap-2.5 pt-1">
          <a
            href="nexton://open"
            onClick={() => setTimeout(handleDismiss, 1500)}
            className="flex-1 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md shadow-indigo-600/20 flex items-center justify-center gap-1.5 transition-all"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Launch Nexton Desktop</span>
          </a>
          <button
            onClick={handleDismiss}
            className="py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors"
          >
            Later
          </button>
        </div>
      </div>
    </div>
  );
}

export default DesktopWakeBanner;
