"use client";

import React from "react";

export function PageSkeleton({ cards = 4, rows = 5 }: { cards?: number; rows?: number }) {
  return (
    <div className="space-y-6 w-full animate-pulse">
      {/* Stat Cards Skeleton */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: cards }).map((_, i) => (
          <div
            key={i}
            className="h-28 rounded-3xl bg-white/80 border border-slate-200/80 p-5 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between">
              <div className="h-3 w-24 bg-slate-200 rounded-full" />
              <div className="h-10 w-10 bg-slate-200 rounded-2xl" />
            </div>
            <div className="h-6 w-16 bg-slate-200 rounded-lg" />
          </div>
        ))}
      </div>

      {/* Content Block Skeleton */}
      <div className="rounded-3xl bg-white/80 border border-slate-200/80 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="h-4 w-48 bg-slate-200 rounded-full" />
          <div className="h-8 w-32 bg-slate-200 rounded-xl" />
        </div>
        <div className="space-y-3 pt-2">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="h-12 w-full bg-slate-100 rounded-2xl" />
          ))}
        </div>
      </div>
    </div>
  );
}

export default PageSkeleton;
