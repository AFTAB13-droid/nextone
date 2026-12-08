"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import pkg from "@/package.json";
import {
  Download,
  Monitor,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  ArrowLeft,
  RefreshCw,
  HardDrive,
  Clock,
} from "lucide-react";

interface ReleaseInfo {
  version: string;
  fileName: string;
  url: string;
  sizeBytes: number | null;
  updatedAt: string | null;
  available: boolean;
}

function formatBytes(bytes?: number | null) {
  if (!bytes || bytes <= 0) return "~95 MB";
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export default function DownloadDesktopPage() {
  const [release, setRelease] = useState<ReleaseInfo>({
    version: pkg.version,
    fileName: `Nexton-Setup-${pkg.version}.exe`,
    url: "https://pub-81b4a4e922c24e3a8e95650e83458a72.r2.dev/releases/Nexton-Setup-latest.exe",
    sizeBytes: null,
    updatedAt: null,
    available: false,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/desktop/latest", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.url) setRelease(data);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 text-white flex flex-col justify-between p-4 sm:p-8 relative overflow-hidden">
      {/* Ambient glows */}
      <div className="absolute -top-32 -left-32 w-96 h-96 bg-indigo-500/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-32 -right-32 w-96 h-96 bg-cyan-500/15 rounded-full blur-3xl pointer-events-none" />

      {/* Top Navigation */}
      <div className="max-w-4xl w-full mx-auto flex items-center justify-between z-10">
        <Link
          href="/login"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-bold text-slate-200 transition-all"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Portal</span>
        </Link>

        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-mono font-bold">
          <Sparkles className="w-3.5 h-3.5" />
          <span>v{release.version}</span>
        </span>
      </div>

      {/* Main Download Card */}
      <div className="max-w-3xl w-full mx-auto my-8 z-10">
        <div className="rounded-[32px] bg-white/5 backdrop-blur-2xl border border-white/15 shadow-2xl p-6 sm:p-10 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-xs font-bold">
                <Monitor className="w-3.5 h-3.5" />
                <span>Nexton Desktop Software • Windows 10 / 11</span>
              </div>
              <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-white">
                Download Nexton for Windows
              </h1>
              <p className="text-sm text-slate-300 max-w-xl leading-relaxed">
                Install the official Nexton desktop app for auto-launch on startup, instant team
                chat, push alerts, offline recovery, and seamless enterprise portal access.
              </p>
            </div>
          </div>

          {/* Release Metadata Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10 flex items-center gap-3">
              <RefreshCw className="w-5 h-5 text-cyan-400 shrink-0" />
              <div>
                <p className="text-[11px] text-slate-400 font-semibold uppercase">Latest Version</p>
                <p className="text-sm font-black text-white font-mono">v{release.version}</p>
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10 flex items-center gap-3">
              <HardDrive className="w-5 h-5 text-indigo-400 shrink-0" />
              <div>
                <p className="text-[11px] text-slate-400 font-semibold uppercase">Installer Size</p>
                <p className="text-sm font-black text-white font-mono">
                  {loading ? "Checking..." : formatBytes(release.sizeBytes)}
                </p>
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10 flex items-center gap-3">
              <Clock className="w-5 h-5 text-emerald-400 shrink-0" />
              <div>
                <p className="text-[11px] text-slate-400 font-semibold uppercase">Updated</p>
                <p className="text-sm font-black text-white">
                  {release.updatedAt
                    ? new Date(release.updatedAt).toLocaleDateString()
                    : "Latest Build"}
                </p>
              </div>
            </div>
          </div>

          {/* Primary Download CTA */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
            <a
              href={release.url}
              download={release.fileName}
              className="flex-1 py-4 px-6 rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-cyan-500 hover:from-indigo-500 hover:to-cyan-400 text-white font-black text-base shadow-xl shadow-indigo-900/40 flex items-center justify-center gap-3 transition-all hover:-translate-y-0.5"
            >
              <Download className="w-5 h-5" />
              <span>Download Installer (.exe)</span>
            </a>
          </div>

          {!loading && !release.available && (
            <p className="text-xs text-amber-300/90 bg-amber-500/10 border border-amber-400/20 rounded-xl px-4 py-2.5">
              Automated release build is syncing. Once the GitHub Actions workflow finishes its
              first run, the latest `.exe` will download directly from this button.
            </p>
          )}

          {/* Quick Install Guide */}
          <div className="pt-4 border-t border-white/10 space-y-3">
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Quick Installation Steps</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-300">
              <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-1">
                <span className="font-black text-indigo-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" /> 1. Download
                </span>
                <p>Click the Download button above to save the Nexton Setup `.exe` file.</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-1">
                <span className="font-black text-indigo-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" /> 2. SmartScreen
                </span>
                <p>
                  If Windows shows &ldquo;Windows protected your PC&rdquo;, click{" "}
                  <strong className="text-white">More info → Run anyway</strong>.
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-1">
                <span className="font-black text-indigo-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" /> 3. Sign In Once
                </span>
                <p>Open Nexton from your Desktop shortcut and sign in with your company account.</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="max-w-4xl w-full mx-auto text-center text-xs text-slate-400 z-10">
        &copy; {new Date().getFullYear()} Nexton Enterprise Platform • Version {release.version}
      </div>
    </div>
  );
}
