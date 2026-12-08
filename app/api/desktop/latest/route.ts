import { NextResponse } from "next/server";
import pkg from "@/package.json";

export const dynamic = "force-dynamic";

export async function GET() {
  const publicBase = (
    process.env.R2_PUBLIC_URL || "https://pub-81b4a4e922c24e3a8e95650e83458a72.r2.dev"
  ).replace(/\/+$/, "");

  const fallback = {
    version: pkg.version,
    fileName: `Nexton-Setup-${pkg.version}.exe`,
    url: `${publicBase}/releases/Nexton-Setup-latest.exe`,
    sizeBytes: null as number | null,
    updatedAt: null as string | null,
    available: false,
  };

  try {
    const res = await fetch(`${publicBase}/releases/latest.json`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      return NextResponse.json({
        version: data.version || pkg.version,
        fileName: data.fileName || `Nexton-Setup-${data.version || pkg.version}.exe`,
        url: data.url || `${publicBase}/releases/Nexton-Setup-latest.exe`,
        sizeBytes: typeof data.sizeBytes === "number" ? data.sizeBytes : null,
        updatedAt: data.updatedAt || null,
        available: true,
      });
    }
  } catch {}

  return NextResponse.json(fallback);
}
