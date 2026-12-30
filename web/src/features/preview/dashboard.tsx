"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, MonitorPlay } from "lucide-react";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Card, PageHeader } from "@/components/ui/card";
import { primaryLink, secondaryLink, textLink } from "@/components/ui/link-styles";
import { Skeleton, SkeletonRows } from "@/components/ui/spinner";
import { CAMERA_STATUS_POLL_MS, CameraStatusBadge } from "@/features/cameras/camera-parts";
import { eventsApi } from "@/lib/api/endpoints/events";
import { incidentsApi } from "@/lib/api/endpoints/incidents";
import { errorMessage } from "@/lib/format";
import { dayBars } from "./analytics";
import { ChartTable, ColumnChart, StatTile } from "./charts";
import { IncidentStatusBadge, SeverityBadge, shortDate, simulatedNote } from "./common";
import { EventRows } from "./events";
import { analyticsQuery, camerasQuery } from "./queries";

/** DR-01, DR-02 (PID02): camera status, recent events, open incidents and a 7-day trend. */
export function Dashboard() {
  const cameras = useQuery({ ...camerasQuery, refetchInterval: CAMERA_STATUS_POLL_MS });
  const recent = useQuery({ queryKey: ["events", "recent"], queryFn: () => eventsApi.list({ page_size: 5 }) });
  const toReview = useQuery({ queryKey: ["events", "to-review"], queryFn: () => eventsApi.list({ reviewed: "no", page_size: 1 }) });
  const incidents = useQuery({ queryKey: ["incidents", "dashboard"], queryFn: () => incidentsApi.list({}) });
  const trend = useQuery(analyticsQuery(7));

  const list = cameras.data ?? [];
  const online = list.filter((c) => c.status === "online" && !c.privacy_mode).length;
  const attention = list.filter((c) => c.status !== "online" && !c.privacy_mode);
  const open = incidents.data?.filter((i) => i.status !== "closed") ?? [];
  const critical = open.filter((i) => i.severity === "critical").length;
  // The same numbers as the chart, so the tile and its last bar always agree.
  const today = trend.data?.days.at(-1);
  const withSimulated = (text: string, simulated = 0) => [text, simulatedNote(simulated)].filter(Boolean).join(" · ");
  const cameraNote =
    list.length === 0
      ? "No cameras yet"
      : attention.length
        ? `${attention.length} need${attention.length === 1 ? "s" : ""} attention`
        : online === list.length
          ? "All online"
          : `${list.length - online} in privacy mode`;

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Your home, at a glance."
        actions={
          <Link href="/homeowner/live" className={primaryLink}>
            <MonitorPlay className="size-4" aria-hidden="true" />
            View live monitoring
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cameras.isPending ? (
          <Skeleton className="h-28 rounded-[var(--radius-card)]" />
        ) : (
          <StatTile
            label="Cameras online"
            value={cameras.data ? `${online} / ${list.length}` : "–"}
            note={cameras.data ? cameraNote : undefined}
          />
        )}
        <StatTile label="Events today" value={today?.total ?? "–"} note={withSimulated("Potential detections", today?.simulated)} />
        <StatTile
          label="Needs review"
          value={toReview.data?.total ?? "–"}
          note={withSimulated("Waiting for your decision", toReview.data?.simulated)}
        />
        <StatTile label="Open incidents" value={incidents.data ? open.length : "–"} note={incidents.data ? `${critical} critical` : undefined} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card>
          <div className="flex items-baseline justify-between">
            <h2 className="text-[15px] font-medium">Event trend</h2>
            <Link href="/homeowner/analytics" className={`${textLink} text-sm`}>
              Analytics
            </Link>
          </div>
          <p className="mb-4 text-xs text-text-muted">
            {withSimulated("Potential events per day, last 7 days", trend.data?.simulated)}
          </p>
          {trend.isError && <Alert tone="error">{errorMessage(trend.error)}</Alert>}
          {trend.isPending && <Skeleton className="h-48 w-full" />}
          {trend.data && (
            <>
              <ColumnChart bars={dayBars(trend.data)} unit={["event", "events"]} label="Potential events per day, last 7 days" height={160} />
              <ChartTable
                caption="Potential events per day"
                columns={["Day", "Events"]}
                rows={trend.data.days.map((d) => [d.date, d.total])}
              />
            </>
          )}
        </Card>

        <Card>
          <div className="flex items-baseline justify-between">
            <h2 className="text-[15px] font-medium">Camera status</h2>
            <Link href="/homeowner/cameras" className={`${textLink} text-sm`}>
              Cameras
            </Link>
          </div>
          {cameras.isPending && <SkeletonRows rows={2} />}
          {cameras.isError && <Alert tone="error">{errorMessage(cameras.error)}</Alert>}
          {cameras.data?.length === 0 && <p className="mt-3 text-sm text-text-muted">No cameras yet.</p>}
          <ul className="mt-3 divide-y divide-border">
            {list.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate text-sm text-text">{c.name}</span>
                  <span className="block text-xs text-text-muted">{c.location_label ?? c.property_name}</span>
                </span>
                <CameraStatusBadge camera={c} />
              </li>
            ))}
          </ul>
          {attention.length > 0 && (
            <p className="mt-3 text-xs text-text-muted">Check power or the network for cameras that are not online.</p>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card flush>
          <div className="flex items-baseline justify-between border-b border-border px-4 py-3">
            <h2 className="text-[15px] font-medium">Recent events</h2>
            <Link href="/homeowner/events" className={`${textLink} inline-flex items-center gap-1 text-sm`}>
              View all <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
          {recent.isPending && <SkeletonRows rows={5} />}
          {recent.isError && (
            <Alert tone="error" className="m-4">
              {errorMessage(recent.error)}
            </Alert>
          )}
          {recent.data?.items.length === 0 && <p className="p-6 text-center text-sm text-text-muted">No events yet.</p>}
          {recent.data && <EventRows events={recent.data.items} compact />}
        </Card>

        <Card flush>
          <div className="flex items-baseline justify-between border-b border-border px-4 py-3">
            <h2 className="text-[15px] font-medium">Open incidents</h2>
            <Link href="/homeowner/incidents" className={`${textLink} text-sm`}>
              All incidents
            </Link>
          </div>
          {incidents.isPending && <SkeletonRows rows={2} />}
          {incidents.isError && (
            <Alert tone="error" className="m-4">
              {errorMessage(incidents.error)}
            </Alert>
          )}
          {incidents.data && open.length === 0 && <p className="p-6 text-center text-sm text-text-muted">No open incidents.</p>}
          <ul className="divide-y divide-border">
            {open.slice(0, 4).map((i) => (
              <li key={i.id}>
                <Link href={`/homeowner/incidents/${i.id}`} className="block px-4 py-3 hover:bg-surface-raised">
                  <span className="font-mono text-xs text-text-muted">{i.id}</span>
                  <span className="block text-sm font-medium text-text">{i.title}</span>
                  <span className="mt-1.5 flex flex-wrap items-center gap-2">
                    <SeverityBadge value={i.severity} />
                    <IncidentStatusBadge status={i.status} />
                    <span className="text-xs text-text-muted">{shortDate(i.created_at)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {open.length > 4 && (
            <Link href="/homeowner/incidents" className={`${secondaryLink} m-4`}>
              {open.length - 4} more
            </Link>
          )}
        </Card>
      </div>
      <p className="mt-6 text-xs text-text-muted">AI-assisted, human-reviewed. Detections may be wrong or missed.</p>
    </>
  );
}
