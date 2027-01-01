"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { tableClass, tbodyClass, tdClass, thClass, theadClass } from "@/components/ui/card";

/**
 * Small, dependency-free charts. Following DESIGN.md
 * ("colour only for meaning"), single-series bars are neutral grey; status
 * colours appear only where the bar IS a status (confirmed / false alarm /
 * needs review). Every chart has hover + keyboard tooltips and a table view.
 */

/** Rounds up to 1, 2 or 5 x 10^n so the axis has clean numbers. */
export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 5, 10].find((m) => m * power >= value) ?? 10;
  return step * power;
}

export interface Bar {
  key: string;
  label: string;
  /** Long label for the tooltip and table (e.g. full date). */
  title?: string;
  value: number;
}

/** "Show as table": every value reachable without hovering. */
export function ChartTable({ caption, columns, rows }: { caption: string; columns: string[]; rows: ReactNode[][] }) {
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-xs font-medium text-accent">Show as table</summary>
      <div className="mt-2 max-h-64 overflow-auto rounded-[var(--radius-button)] border border-border">
        <table className={tableClass}>
          <caption className="sr-only">{caption}</caption>
          <thead className={theadClass}>
            <tr>
              {columns.map((c) => (
                <th key={c} scope="col" className={thClass}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={tbodyClass}>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((cell, j) => (
                  <td key={j} className={`${tdClass} py-2 ${j > 0 ? "font-mono" : ""}`}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Vertical bars over time (one series). */
export function ColumnChart({
  bars,
  unit,
  height = 180,
  max: fixedMax,
  label,
  showAxis = true,
  everyNthLabel = 1,
}: {
  bars: Bar[];
  unit: [string, string];
  height?: number;
  max?: number;
  label: string;
  showAxis?: boolean;
  everyNthLabel?: number;
}) {
  const [active, setActive] = useState<string | null>(null);
  const max = fixedMax ?? niceMax(Math.max(...bars.map((b) => b.value), 1));
  const word = (n: number) => `${n} ${n === 1 ? unit[0] : unit[1]}`;
  return (
    <figure aria-label={label} className="min-w-0">
      <div className="flex gap-2">
        {showAxis && (
          <div className="flex flex-col justify-between text-right font-mono text-[11px] text-text-muted tabular-nums" style={{ height }} aria-hidden="true">
            <span>{max}</span>
            <span>{max / 2}</span>
            <span>0</span>
          </div>
        )}
        <div className="relative min-w-0 flex-1" style={{ height }}>
          {/* Recessive grid: top, middle, baseline. */}
          <div aria-hidden="true" className="absolute inset-x-0 top-0 border-t border-dashed border-border" />
          <div aria-hidden="true" className="absolute inset-x-0 top-1/2 border-t border-dashed border-border" />
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 border-t border-border-strong" />
          <ul className="absolute inset-0 flex items-end gap-[2px]">
            {bars.map((b) => {
              const isActive = active === b.key;
              return (
                <li key={b.key} className="relative flex h-full min-w-0 flex-1 items-end justify-center">
                  <span
                    tabIndex={0}
                    role="img"
                    aria-label={`${b.title ?? b.label}: ${word(b.value)}`}
                    onPointerEnter={() => setActive(b.key)}
                    onPointerLeave={() => setActive(null)}
                    onFocus={() => setActive(b.key)}
                    onBlur={() => setActive(null)}
                    className="flex h-full w-full max-w-10 items-end justify-center"
                  >
                    <span
                      className={`block w-full rounded-t-[4px] ${isActive ? "bg-primary" : "bg-text-muted"}`}
                      style={{ height: `${(b.value / max) * 100}%`, minHeight: b.value ? 2 : 0 }}
                    />
                  </span>
                  {isActive && (
                    <span
                      role="tooltip"
                      className="pointer-events-none absolute bottom-full z-10 mb-1 rounded-[var(--radius-button)] border border-border bg-surface px-2 py-1 text-xs whitespace-nowrap shadow-[var(--shadow-card)]"
                    >
                      <strong className="font-mono text-text tabular-nums">{b.value}</strong>{" "}
                      <span className="text-text-muted">{b.title ?? b.label}</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <div className={`mt-1 flex gap-[2px] font-mono text-[11px] text-text-muted ${showAxis ? "pl-8" : ""}`} aria-hidden="true">
        {bars.map((b, i) => (
          // A skipped neighbour leaves room, so a label may be wider than its own narrow bar.
          <span key={b.key} className={`flex min-w-0 flex-1 justify-center ${everyNthLabel > 1 ? "whitespace-nowrap" : "truncate"}`}>
            {i % everyNthLabel === 0 ? b.label : ""}
          </span>
        ))}
      </div>
    </figure>
  );
}

/** Horizontal bars with the value at the end (camera comparison). */
export function BarList({ rows, label }: { rows: { key: string; label: string; value: number }[]; label: string }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul aria-label={label} className="space-y-3">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(0,9rem)_1fr_3rem] items-center gap-3 text-sm">
          <span className="truncate text-text-muted" title={r.label}>
            {r.label}
          </span>
          <span className="h-2.5 rounded-full bg-surface-sunken" aria-hidden="true">
            <span className="block h-full rounded-full bg-text-muted" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="text-right font-mono font-medium text-text tabular-nums">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

export interface Segment {
  key: string;
  label: string;
  value: number;
  /** A status token: success / warning / neutral … */
  tone: "success" | "warning" | "neutral" | "danger";
}

/** Part-to-whole bar (e.g. confirmed vs false alarm vs needs review) with a legend. */
export function SegmentBar({ segments, label }: { segments: Segment[]; label: string }) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const pct = (v: number) => (total ? Math.round((v / total) * 1000) / 10 : 0);
  return (
    <figure aria-label={label}>
      <div className="flex h-3 gap-[2px] overflow-hidden rounded-full bg-surface-sunken" aria-hidden="true">
        {segments
          .filter((s) => s.value > 0)
          .map((s) => (
            <span
              key={s.key}
              title={`${s.label}: ${s.value}`}
              className="block h-full bg-[var(--seg)]"
              style={{ width: `${pct(s.value)}%`, "--seg": `var(--color-${s.tone})` } as CSSProperties}
            />
          ))}
      </div>
      <ul className="mt-4 divide-y divide-border">
        {segments.map((s) => (
          <li key={s.key} className="flex items-center gap-2 py-2.5 text-sm">
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-sm bg-[var(--seg)]"
              style={{ "--seg": `var(--color-${s.tone})` } as CSSProperties}
            />
            <span className="flex-1 text-text-muted">{s.label}</span>
            <span className="font-mono font-semibold text-text tabular-nums">{s.value}</span>
            <span className="w-14 text-right font-mono text-xs text-text-muted tabular-nums">{pct(s.value)}%</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** KPI tile (headline number + one line of context). */
export function StatTile({ label, value, note, icon }: { label: string; value: ReactNode; note?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-border bg-surface p-5 shadow-[var(--shadow-card)]">
      <p className="flex items-center gap-2 text-sm text-text-muted">
        {icon}
        {label}
      </p>
      <p className="mt-2 font-mono text-3xl font-semibold tracking-tight text-text tabular-nums">{value}</p>
      {note && <p className="mt-1 text-xs text-text-muted">{note}</p>}
    </div>
  );
}
