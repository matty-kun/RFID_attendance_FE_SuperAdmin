import React from 'react';
import hawiWavingImg from '../../assets/illustrations/Hawi Waving.png';

/**
 * Shimmer skeleton matching the Super Admin page layout (header + 3 KPI cards + filter bar + table)
 * so route transitions inside SuperAdminLayout feel instant with zero layout flash.
 */
export const PageSkeleton: React.FC = () => (
  <div
    role="status"
    aria-live="polite"
    aria-label="Loading page"
    className="mx-auto w-full max-w-[1180px] space-y-5 animate-pulse"
  >
    {/* Header row */}
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div className="space-y-2">
        <div className="h-7 w-44 rounded-xl bg-slate-200/80" />
        <div className="h-3.5 w-64 rounded-lg bg-slate-200/60" />
      </div>
      <div className="flex items-center gap-2">
        <div className="h-9 w-28 rounded-xl bg-slate-200/70" />
        <div className="h-9 w-32 rounded-xl bg-purple-100/80" />
      </div>
    </div>

    {/* 3 Summary Cards */}
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="h-3.5 w-24 rounded-md bg-slate-200/70" />
            <div className="h-8 w-8 rounded-xl bg-purple-50" />
          </div>
          <div className="h-7 w-20 rounded-lg bg-slate-200/80" />
          <div className="h-3 w-36 rounded-md bg-slate-100" />
        </div>
      ))}
    </div>

    {/* Filter Toolbar */}
    <div className="flex flex-wrap items-center gap-2.5">
      <div className="h-10 flex-1 min-w-[200px] max-w-xs rounded-xl bg-white border border-slate-200/80" />
      <div className="h-10 w-40 rounded-xl bg-white border border-slate-200/80" />
      <div className="h-10 w-36 rounded-xl bg-white border border-slate-200/80" />
      <div className="h-10 w-32 rounded-xl bg-white border border-slate-200/80" />
    </div>

    {/* Table Container */}
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-3">
      <div className="grid grid-cols-4 gap-4 pb-2 border-b border-slate-100">
        <div className="h-3 w-20 rounded bg-slate-200/70" />
        <div className="h-3 w-24 rounded bg-slate-200/70" />
        <div className="h-3 w-20 rounded bg-slate-200/70" />
        <div className="h-3 w-16 rounded bg-slate-200/70 justify-self-end" />
      </div>
      {[0, 1, 2, 3, 4, 5].map((row) => (
        <div
          key={row}
          className="flex items-center justify-between gap-4 py-2.5 border-b border-slate-100/80 last:border-b-0"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="h-8 w-8 shrink-0 rounded-full bg-purple-100/70" />
            <div className="space-y-1.5 flex-1 max-w-[220px]">
              <div className="h-3.5 w-3/4 rounded bg-slate-200/80" />
              <div className="h-2.5 w-1/2 rounded bg-slate-100" />
            </div>
          </div>
          <div className="hidden sm:block h-3.5 w-36 rounded bg-slate-200/60" />
          <div className="hidden md:block h-6 w-20 rounded-full bg-slate-100" />
          <div className="h-7 w-16 rounded-lg bg-slate-100" />
        </div>
      ))}
    </div>
  </div>
);

/**
 * Centered static Hawi screen used only during initial app boot / auth session check
 * before SuperAdminLayout is mounted.
 */
export const AuthBootLoader: React.FC = () => (
  <div
    role="status"
    aria-live="polite"
    className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-6 text-center"
  >
    <img
      src={hawiWavingImg}
      alt="Hawi loading"
      className="h-24 w-24 object-contain select-none drop-shadow-xs"
    />
    <div className="mt-4 flex items-center gap-2 text-xs font-bold text-[#756883]">
      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#E9DCFA] border-t-[#7026B7]" />
      <span>Loading Presnt…</span>
    </div>
  </div>
);
