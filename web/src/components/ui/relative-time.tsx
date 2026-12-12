import { formatDateTime, formatRelative } from "@/lib/format";

/** DESIGN.md 7.5: relative time ("2 min ago") with the exact time in a tooltip. */
export function RelativeTime({ iso, className = "" }: { iso: string; className?: string }) {
  const exact = formatDateTime(iso);
  return (
    <time dateTime={iso} title={exact} className={`font-mono tabular-nums ${className}`}>
      {formatRelative(iso)}
    </time>
  );
}
