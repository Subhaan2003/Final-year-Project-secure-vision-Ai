import type { ReactNode } from "react";

/** Solid card. `flush` removes the padding (for tables that run edge to edge). */
export function Card({
  children,
  className = "",
  flush = false,
}: {
  children: ReactNode;
  className?: string;
  flush?: boolean;
}) {
  return (
    <section
      className={`overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-subtle)] ${flush ? "" : "p-6"} ${className}`}
    >
      {children}
    </section>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold text-ink">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** Small neutral label (e.g. role chips). Status uses <StatusBadge>. */
export function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-[var(--radius-button)] border border-line bg-raised px-2 py-0.5 text-xs font-medium text-ink">
      {children}
    </span>
  );
}

/** Table styling shared by every list (solid, not glass). */
export const tableClass = "w-full text-left text-sm tabular-nums";
export const theadClass = "bg-raised text-xs tracking-wide text-muted uppercase";
export const thClass = "px-4 py-3 font-medium";
export const tdClass = "px-4 py-3";
export const tbodyClass = "divide-y divide-line";
