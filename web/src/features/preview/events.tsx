"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Card, PageHeader } from "@/components/ui/card";
import { SelectField, TextField } from "@/components/ui/field";
import { secondaryLink } from "@/components/ui/link-styles";
import { Pagination } from "@/components/ui/pagination";
import { PillTabs } from "@/components/ui/pill-tabs";
import { RelativeTime } from "@/components/ui/relative-time";
import { SkeletonRows } from "@/components/ui/spinner";
import { eventsApi } from "@/lib/api/endpoints/events";
import { EVENT_TYPES, type EventQuery, type EventType, type SecurityEvent } from "@/lib/api/preview-types";
import { errorMessage } from "@/lib/format";
import { EVENT_SHORT, EventTypeLabel, ReviewBadge, dayRange, percent, simulatedNote } from "./common";
import { EvidenceThumb, SimulatedTag, useThumbLinks } from "./evidence";
import { camerasQuery, zonesQuery } from "./queries";

/** One event per row: thumbnail, type, camera/zone, time, confidence, review state. */
export function EventRows({ events, compact = false }: { events: SecurityEvent[]; compact?: boolean }) {
  const links = useThumbLinks(events, !compact);
  return (
    <ul className="divide-y divide-border">
      {events.map((e) => (
        <li key={e.id}>
          <Link
            href={`/homeowner/events/${e.id}`}
            className="flex items-center gap-4 px-4 py-3 hover:bg-surface-raised"
            aria-label={`${e.id}: ${EVENT_SHORT[e.type]} at ${e.camera_name}`}
          >
            {!compact && <EvidenceThumb event={e} link={e.media.kind === "none" ? null : links[e.media.evidence_id ?? ""]} />}
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <EventTypeLabel type={e.type} />
                {e.simulated && <SimulatedTag />}
              </span>
              <span className="mt-0.5 block truncate text-xs text-text-muted">
                {e.camera_name}
                {e.zone_name && ` · ${e.zone_name}`} · <span className="font-mono">{e.id}</span>
              </span>
            </span>
            <span className="hidden w-28 text-xs text-text-muted sm:block">
              <RelativeTime iso={e.occurred_at} />
            </span>
            {!compact && (
              <span className="hidden w-16 text-right font-mono text-xs text-text-muted tabular-nums md:block" title="AI confidence (not a certainty)">
                {percent(e.confidence)}
              </span>
            )}
            <span className="w-32 text-right">
              <ReviewBadge status={e.review.status} type={e.type} />
            </span>
            <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

type Reviewed = "all" | "no" | "yes";

/** EE-01..03, EE-07, UE-10 (PID07): event history with filters, sorting and pages. */
export function EventsList() {
  const [type, setType] = useState<EventType | "">("");
  const [cameraId, setCameraId] = useState("");
  const [zoneId, setZoneId] = useState("");
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  const [reviewed, setReviewed] = useState<Reviewed>("all");
  const [sort, setSort] = useState<NonNullable<EventQuery["sort"]>>("newest");
  const [page, setPage] = useState(1);
  const cameras = useQuery(camerasQuery);
  const zones = useQuery(zonesQuery(cameraId || undefined));

  const query: EventQuery = {
    type: type || undefined,
    camera_id: cameraId || undefined,
    zone_id: zoneId || undefined,
    from: fromDay ? dayRange(fromDay).from : undefined,
    to: toDay ? dayRange(toDay).to : undefined,
    reviewed: reviewed === "all" ? undefined : reviewed,
    sort,
    page,
    page_size: 20,
  };
  const events = useQuery({
    queryKey: ["events", query],
    queryFn: () => eventsApi.list(query),
    placeholderData: keepPreviousData,
  });

  // Every filter change starts again at page 1.
  const set =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setPage(1);
    };
  const dateError = fromDay && toDay && fromDay > toDay ? "The start date is after the end date." : undefined;

  return (
    <>
      <PageHeader
        title="Events"
        description="Everything the AI flagged as potential. You decide what is real."
        actions={
          <Link href="/homeowner/events/timeline" className={secondaryLink}>
            <CalendarDays className="size-4" aria-hidden="true" />
            Daily timeline
          </Link>
        }
      />
      <Card flush>
        <div className="grid gap-4 border-b border-border p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <SelectField label="Type" value={type} onChange={(e) => set(setType)(e.target.value as EventType | "")}>
            <option value="">All types</option>
            {EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {EVENT_SHORT[t]}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Camera"
            value={cameraId}
            onChange={(e) => {
              set(setCameraId)(e.target.value);
              setZoneId("");
            }}
          >
            <option value="">All cameras</option>
            {cameras.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          <SelectField label="Zone" value={zoneId} onChange={(e) => set(setZoneId)(e.target.value)}>
            <option value="">All zones</option>
            {zones.data
              ?.filter((z) => z.kind !== "exclusion")
              .map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                  {cameraId ? "" : ` (${cameras.data?.find((c) => c.id === z.camera_id)?.name ?? "camera"})`}
                </option>
              ))}
          </SelectField>
          <TextField label="From" type="date" value={fromDay} onChange={(e) => set(setFromDay)(e.target.value)} />
          <TextField label="To" type="date" value={toDay} error={dateError} onChange={(e) => set(setToDay)(e.target.value)} />
          <SelectField
            label="Sort by"
            value={sort}
            onChange={(e) => set(setSort)(e.target.value as NonNullable<EventQuery["sort"]>)}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="confidence">Highest confidence</option>
          </SelectField>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <PillTabs<Reviewed>
            label="Review state"
            value={reviewed}
            onChange={set(setReviewed)}
            options={[
              { value: "all", label: "All" },
              { value: "no", label: "Needs review" },
              { value: "yes", label: "Reviewed" },
            ]}
          />
          {events.data && (
            <p className="font-mono text-xs text-text-muted tabular-nums">
              {events.data.total} {events.data.total === 1 ? "event" : "events"}
              {events.data.simulated > 0 && ` · ${simulatedNote(events.data.simulated)}`}
            </p>
          )}
        </div>
        {events.isPending && <SkeletonRows rows={6} />}
        {events.isError && (
          <Alert tone="error" className="m-4">
            {errorMessage(events.error)}
          </Alert>
        )}
        {events.data && events.data.items.length === 0 && (
          <p className="p-8 text-center text-sm text-text-muted">No events match your filters.</p>
        )}
        {events.data && events.data.items.length > 0 && (
          <div className={events.isPlaceholderData ? "opacity-60" : ""}>
            <EventRows events={events.data.items} />
          </div>
        )}
      </Card>
      {events.data && (
        <Pagination page={events.data.page} pageSize={events.data.page_size} total={events.data.total} onPage={setPage} />
      )}
      <p className="mt-4 text-xs text-text-muted">
        AI-assisted, human-reviewed. Detections may be wrong or missed. Evidence is deleted after the retention period.
      </p>
    </>
  );
}
