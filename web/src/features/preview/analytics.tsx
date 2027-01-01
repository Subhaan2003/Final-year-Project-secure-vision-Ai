"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { SelectField } from "@/components/ui/field";
import { PillTabs } from "@/components/ui/pill-tabs";
import { Skeleton } from "@/components/ui/spinner";
import { EVENT_TYPES, type Analytics } from "@/lib/api/preview-types";
import { errorMessage } from "@/lib/format";
import { BarList, ChartTable, ColumnChart, SegmentBar, StatTile, niceMax, type Bar } from "./charts";
import { EVENT_ICONS, EVENT_SHORT, simulatedNote } from "./common";
import { analyticsQuery, camerasQuery } from "./queries";
import { saveBlob } from "./scene";

const dayLabel = (date: string, long = false) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, long ? { weekday: "short", day: "numeric", month: "short" } : { day: "numeric", month: "short" });

export const dayBars = (a: Analytics): Bar[] =>
  a.days.map((d) => ({ key: d.date, label: dayLabel(d.date), title: dayLabel(d.date, true), value: d.total }));

const share = (part: number, total: number) => (total ? `${Math.round((part / total) * 1000) / 10}%` : "0%");

/**
 * Camera and property names come from people. A cell that starts like a
 * formula would run in Excel or Google Sheets, so it gets a ' in front.
 */
function cell(value: string | number): string {
  if (typeof value === "number") return String(value);
  const text = /^[\s\u0000-\u001f]*[=+\-@\uff1d\uff0b\uff0d\uff20]|^[\t\r\n]/.test(value) ? `'${value}` : value;
  return /[",;\t\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Name for a camera in the report: removed ones, and homes when there is more than one, are named. */
function cameraLabel(c: Analytics["by_camera"][number], all: Analytics["by_camera"]): string {
  const homes = new Set(all.map((x) => x.property_name)).size;
  return `${c.camera_name}${c.camera_id === null ? " (removed)" : ""}${homes > 1 ? ` · ${c.property_name}` : ""}`;
}

/** DR-03: what the page shows, as a CSV file (opens in Excel or Google Sheets). */
export function analyticsCsv(a: Analytics, cameraName: string): string {
  const rows: (string | number)[][] = [
    ["Secure Vision AI report"],
    ["From", a.days[0]?.date ?? "", "To", a.days.at(-1)?.date ?? ""],
    ["Time zone", a.time_zone],
    ["Cameras", cameraName],
    ["Note", "Counts are potential AI detections, not verified threats."],
    [],
    ["Summary", "Count"],
    ["Potential events", a.total],
    ["Simulated (test data, included)", a.simulated],
    ["Confirmed", a.review.confirmed],
    ["False alarm / false positive", a.review.false_alarm],
    ["Needs review", a.review.unreviewed],
    ...EVENT_TYPES.map((t) => [EVENT_SHORT[t], a.by_type[t]]),
    [],
    ["Date", "Total", ...EVENT_TYPES.map((t) => EVENT_SHORT[t]), "Simulated (included)"],
    ...a.days.map((d) => [d.date, d.total, ...EVENT_TYPES.map((t) => d.by_type[t]), d.simulated]),
    [],
    ["Camera", "Property", "Events"],
    ...a.by_camera.map((c) => [`${c.camera_name}${c.camera_id === null ? " (removed)" : ""}`, c.property_name, c.count]),
  ];
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

/** DR-02, DR-03 (PID09): trends by type and camera, review outcomes, downloadable report. */
export function AnalyticsScreen() {
  const [days, setDays] = useState<"7" | "30">("7");
  const [cameraId, setCameraId] = useState("");
  const cameras = useQuery(camerasQuery);
  const data = useQuery({ ...analyticsQuery(days === "30" ? 30 : 7, cameraId), placeholderData: keepPreviousData });
  const a = data.data;
  const cameraName = cameras.data?.find((c) => c.id === cameraId)?.name ?? "All cameras";

  function exportReport() {
    if (!a) return;
    // The first character tells Excel that the file is UTF-8, so names in Urdu are readable.
    const blob = new Blob(["\ufeff", analyticsCsv(a, cameraName)], { type: "text/csv;charset=utf-8" });
    saveBlob(blob, `secure-vision-report-${a.days.at(-1)?.date ?? "export"}.csv`);
  }

  const typeMax = a ? niceMax(Math.max(...a.days.flatMap((d) => EVENT_TYPES.map((t) => d.by_type[t])), 1)) : 1;
  const every = days === "30" ? 5 : 1;

  return (
    <>
      <PageHeader
        title="Analytics"
        description="Patterns across your property."
        actions={
          <Button variant="secondary" onClick={exportReport} disabled={!a || data.isPlaceholderData || data.isError}>
            <Download className="size-4" aria-hidden="true" />
            Download report (CSV)
          </Button>
        }
      />
      {/* Filters: one row above everything they scope. */}
      <div className="mb-6 flex flex-wrap items-end gap-4">
        <PillTabs<"7" | "30">
          label="Period"
          value={days}
          onChange={setDays}
          options={[
            { value: "7", label: "Last 7 days" },
            { value: "30", label: "Last 30 days" },
          ]}
        />
        <SelectField label="Camera" className="w-56" value={cameraId} onChange={(e) => setCameraId(e.target.value)}>
          <option value="">All cameras</option>
          {cameras.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
      </div>

      {data.isError && <Alert tone="error">{errorMessage(data.error)}</Alert>}
      {data.isPending && (
        <div role="status" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <span className="sr-only">Loading…</span>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 rounded-[var(--radius-card)]" />
          ))}
        </div>
      )}
      {a && !data.isError && (
        <div className={`space-y-6 ${data.isPlaceholderData ? "opacity-60" : ""}`}>
          {a.simulated > 0 && (
            <Alert tone="info">
              Everything on this page {simulatedNote(a.simulated)} {a.simulated === 1 ? "event" : "events"}: test data, not real
              detections.
            </Alert>
          )}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile
              label="Potential events"
              value={a.total}
              note={[`${a.days.at(-1)?.total ?? 0} today`, simulatedNote(a.simulated)].filter(Boolean).join(" · ")}
            />
            <StatTile label="Confirmed by you" value={a.review.confirmed} note={`${share(a.review.confirmed, a.total)} of all events`} />
            <StatTile label="False alarms" value={a.review.false_alarm} note={`${share(a.review.false_alarm, a.total)} of all events`} />
            <StatTile label="Needs review" value={a.review.unreviewed} note={`${share(a.review.unreviewed, a.total)} of all events`} />
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
            <Card>
              <h2 className="text-[15px] font-medium">Event trend</h2>
              <p className="mb-4 text-xs text-text-muted">Potential events per day</p>
              <ColumnChart bars={dayBars(a)} unit={["event", "events"]} label="Potential events per day" everyNthLabel={every} />
              <ChartTable
                caption="Potential events per day"
                columns={["Day", "Events"]}
                rows={a.days.map((d) => [dayLabel(d.date, true), d.total])}
              />
            </Card>
            <Card>
              <h2 className="text-[15px] font-medium">Confirmed vs dismissed</h2>
              <p className="mb-4 text-xs text-text-muted">Your review outcomes for this period</p>
              <SegmentBar
                label="Review outcomes"
                segments={[
                  { key: "confirmed", label: "Confirmed", value: a.review.confirmed, tone: "success" },
                  { key: "false_alarm", label: "False alarm", value: a.review.false_alarm, tone: "neutral" },
                  { key: "unreviewed", label: "Needs review", value: a.review.unreviewed, tone: "warning" },
                ]}
              />
            </Card>
          </div>

          <Card>
            <h2 className="text-[15px] font-medium">Trends by event type</h2>
            <p className="mb-4 text-xs text-text-muted">Same scale in every chart, so the sizes compare directly</p>
            <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
              {EVENT_TYPES.map((t) => {
                const Icon = EVENT_ICONS[t];
                return (
                  <div key={t}>
                    <p className="mb-2 flex items-center justify-between text-sm">
                      <span className="flex items-center gap-1.5 text-text">
                        <Icon className="size-4 text-text-muted" aria-hidden="true" />
                        {EVENT_SHORT[t]}
                      </span>
                      <span className="font-mono font-medium text-text tabular-nums">{a.by_type[t]}</span>
                    </p>
                    <ColumnChart
                      bars={a.days.map((d) => ({ key: d.date, label: dayLabel(d.date), title: dayLabel(d.date, true), value: d.by_type[t] }))}
                      unit={["event", "events"]}
                      label={`${EVENT_SHORT[t]} events per day`}
                      height={72}
                      max={typeMax}
                      showAxis={false}
                      everyNthLabel={days === "30" ? 10 : 3}
                    />
                  </div>
                );
              })}
            </div>
            <ChartTable
              caption="Events per day by type"
              columns={["Day", ...EVENT_TYPES.map((t) => EVENT_SHORT[t])]}
              rows={a.days.map((d) => [dayLabel(d.date, true), ...EVENT_TYPES.map((t) => d.by_type[t])])}
            />
          </Card>

          <Card>
            <h2 className="text-[15px] font-medium">Events by camera</h2>
            <p className="mb-4 text-xs text-text-muted">Potential events in this period</p>
            {a.by_camera.length === 0 ? (
              <p className="text-sm text-text-muted">No events in this period.</p>
            ) : (
              <BarList label="Events by camera" rows={a.by_camera.map((c) => ({
                  key: c.camera_id ?? `removed:${c.property_name}:${c.camera_name}`,
                  label: cameraLabel(c, a.by_camera),
                  value: c.count,
                }))} />
            )}
          </Card>
          <p className="text-xs text-text-muted">
            Counts describe potential AI detections, not verified threats. Days are days in your time zone ({a.time_zone}).
          </p>
        </div>
      )}
    </>
  );
}
