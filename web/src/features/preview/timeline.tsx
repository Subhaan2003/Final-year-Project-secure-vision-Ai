"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { TextField } from "@/components/ui/field";
import { SkeletonRows } from "@/components/ui/spinner";
import { eventsApi } from "@/lib/api/endpoints/events";
import type { ReviewStatus, SecurityEvent } from "@/lib/api/preview-types";
import { errorMessage } from "@/lib/format";
import { EVENT_SHORT, REVIEW_LABEL, dayRange, isoDay, timeOfDay, simulatedNote } from "./common";
import { EventRows } from "./events";
import { camerasQuery } from "./queries";

const TONE: Record<ReviewStatus, string> = {
  unreviewed: "var(--color-warning)",
  confirmed: "var(--color-success)",
  false_alarm: "var(--color-neutral)",
};

function shiftDay(day: string, by: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return isoDay(new Date(y, m - 1, d + by));
}

/** Minutes since local midnight, as a share of the day. */
function dayShare(iso: string): number {
  const d = new Date(iso);
  return (d.getHours() * 60 + d.getMinutes()) / (24 * 60);
}

/** EE-09: one day of events per camera on a 24-hour line. */
export function DailyTimeline() {
  const today = isoDay(new Date());
  const [day, setDay] = useState(today);
  const cameras = useQuery(camerasQuery);
  const events = useQuery({
    queryKey: ["events", "day", day],
    queryFn: () => eventsApi.listAll({ ...dayRange(day), sort: "oldest" }),
  });

  const items = events.data?.items ?? [];
  const total = events.data?.total ?? 0;
  const byCamera = new Map<string, { name: string; events: SecurityEvent[] }>();
  for (const c of cameras.data ?? []) byCamera.set(c.id, { name: c.name, events: [] });
  for (const e of items) {
    const key = e.camera_id ?? `removed:${e.camera_name}`; // a removed camera keeps its row
    const row = byCamera.get(key) ?? { name: e.camera_name, events: [] };
    row.events.push(e);
    byCamera.set(key, row);
  }
  const label = new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

  return (
    <>
      <Link href="/homeowner/events" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Events
      </Link>
      <div className="mt-3">
        <PageHeader title="Daily timeline" description="What happened when, across all your cameras." />
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-2">
        <Button variant="secondary" aria-label="Previous day" title="Previous day" onClick={() => setDay(shiftDay(day, -1))}>
          <ChevronLeft className="size-4" aria-hidden="true" />
        </Button>
        <TextField label="Day" type="date" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} className="w-44" />
        <Button
          variant="secondary"
          aria-label="Next day"
          title="Next day"
          disabled={day >= today}
          onClick={() => setDay(shiftDay(day, 1))}
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </Button>
        <p className="ml-2 pb-2 text-sm text-text-muted">
          {label} · <span className="font-mono tabular-nums">{total}</span> {total === 1 ? "event" : "events"}
          {(events.data?.simulated ?? 0) > 0 && ` · ${simulatedNote(events.data!.simulated)}`}
        </p>
      </div>

      <Card>
        {events.isError && <Alert tone="error">{errorMessage(events.error)}</Alert>}
        {total > items.length && (
          <Alert tone="info" className="mb-4">
            Only the first {items.length} events of this day are shown. Use the filters on the Events page for the rest.
          </Alert>
        )}
        <div className="overflow-x-auto">
          <div className="min-w-[560px]">
            <div className="relative ml-36 h-4 font-mono text-[11px] text-text-muted" aria-hidden="true">
              {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => (
                <span key={h} className="absolute top-0" style={{ left: `${(h / 24) * 100}%` }}>
                  {String(h).padStart(2, "0")}
                </span>
              ))}
            </div>
            <ul className="mt-2 space-y-2">
              {[...byCamera.entries()].map(([id, row]) => (
                <li key={id} className="flex items-center gap-4">
                  <span className="w-32 shrink-0 truncate text-sm text-text" title={row.name}>
                    {row.name}
                  </span>
                  <div className="relative h-10 flex-1 rounded-[var(--radius-button)] bg-surface-sunken">
                    {[1, 2, 3, 4, 5, 6, 7].map((i) => (
                      <span key={i} aria-hidden="true" className="absolute inset-y-0 border-l border-border" style={{ left: `${(i / 8) * 100}%` }} />
                    ))}
                    {row.events.map((e) => (
                      <Link
                        key={e.id}
                        href={`/homeowner/events/${e.id}`}
                        aria-label={`${timeOfDay(e.occurred_at)}: ${EVENT_SHORT[e.type]}, ${REVIEW_LABEL[e.review.status]} (${e.id})`}
                        title={`${timeOfDay(e.occurred_at)} · ${EVENT_SHORT[e.type]} · ${REVIEW_LABEL[e.review.status]}`}
                        className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--dot)] ring-2 ring-surface-sunken hover:scale-150"
                        style={{ left: `${dayShare(e.occurred_at) * 100}%`, "--dot": TONE[e.review.status] } as CSSProperties}
                      />
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <ul className="mt-4 flex flex-wrap gap-4 text-xs text-text-muted" aria-label="Legend">
          {(Object.keys(TONE) as ReviewStatus[]).map((s) => (
            <li key={s} className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: TONE[s] }} />
              {REVIEW_LABEL[s]}
            </li>
          ))}
        </ul>
      </Card>

      <Card flush className="mt-6">
        <h2 className="border-b border-border px-4 py-3 text-[15px] font-medium">Events in order</h2>
        {events.isPending && <SkeletonRows rows={4} />}
        {events.data && items.length === 0 && <p className="p-8 text-center text-sm text-text-muted">No events on this day.</p>}
        {items.length > 0 && <EventRows events={items} compact />}
      </Card>
    </>
  );
}
