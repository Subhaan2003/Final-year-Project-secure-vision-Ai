"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { SelectField } from "@/components/ui/field";
import { primaryLink } from "@/components/ui/link-styles";
import { LoadingState } from "@/components/ui/spinner";
import { CAMERA_STATUS_POLL_MS } from "@/features/cameras/camera-parts";
import { propertiesQuery } from "@/features/properties/queries";
import { camerasApi } from "@/lib/api/endpoints/cameras";
import { errorMessage } from "@/lib/format";
import { LivePlayer } from "./live-player";

export type GridLayout = "1x1" | "2x2";
export const FEEDS_PER_PAGE: Record<GridLayout, number> = { "1x1": 1, "2x2": 4 };
type Tab = "all" | "online" | "offline";

/** LM-02 (PID03): live grid with 1x1 and 2x2 layouts, up to 4 feeds at once. */
export function LiveGrid({
  layout,
  onLayoutChange,
}: {
  layout: GridLayout;
  onLayoutChange: (layout: GridLayout) => void;
}) {
  const [tab, setTab] = useState<Tab>("all");
  const [propertyId, setPropertyId] = useState("");
  const [page, setPage] = useState(0);
  const properties = useQuery(propertiesQuery);
  const cameras = useQuery({
    queryKey: ["cameras", { propertyId }],
    queryFn: () => camerasApi.list(propertyId || undefined),
    refetchInterval: CAMERA_STATUS_POLL_MS,
  });

  if (cameras.isPending) return <LoadingState />;
  if (cameras.isError) return <Alert tone="error">{errorMessage(cameras.error)}</Alert>;

  const all = cameras.data;
  const isOnline = (c: (typeof all)[number]) => c.status === "online" && !c.privacy_mode;
  const counts = { all: all.length, online: all.filter(isOnline).length, offline: all.filter((c) => !isOnline(c)).length };
  const filtered = tab === "all" ? all : tab === "online" ? all.filter(isOnline) : all.filter((c) => !isOnline(c));
  const perPage = FEEDS_PER_PAGE[layout];
  const pages = Math.max(1, Math.ceil(filtered.length / perPage));
  const current = Math.min(page, pages - 1);
  const shown = filtered.slice(current * perPage, current * perPage + perPage);

  return (
    <>
      <PageHeader title="Live monitoring" description="A live view of your cameras. Audio is off." />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div role="tablist" aria-label="Show cameras" className="flex gap-1 rounded-[var(--radius-button)] border border-line bg-surface p-1">
          {(["all", "online", "offline"] as Tab[]).map((t) => (
            <button
              key={t}
              role="tab"
              type="button"
              aria-selected={tab === t}
              onClick={() => {
                setTab(t);
                setPage(0);
              }}
              className={`rounded-[var(--radius-button)] px-3 py-1.5 text-sm font-medium tabular-nums ${
                tab === t ? "bg-accent text-accent-ink" : "text-muted hover:text-ink"
              }`}
            >
              {t === "all" ? "All cameras" : t === "online" ? "Online" : "Not live"} ({counts[t]})
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-3">
          <SelectField
            label="Property"
            className="w-48"
            value={propertyId}
            onChange={(e) => {
              setPropertyId(e.target.value);
              setPage(0);
            }}
          >
            <option value="">All properties</option>
            {properties.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Layout"
            className="w-36"
            value={layout}
            onChange={(e) => {
              onLayoutChange(e.target.value as GridLayout);
              setPage(0);
            }}
          >
            <option value="1x1">1 × 1</option>
            <option value="2x2">2 × 2</option>
          </SelectField>
        </div>
      </div>

      {all.length === 0 ? (
        <Card className="text-center">
          <p className="font-medium">No cameras yet</p>
          <Link href="/homeowner/cameras/new" className={`${primaryLink} mt-4`}>
            Add camera
          </Link>
        </Card>
      ) : shown.length === 0 ? (
        <Card className="text-center text-sm text-muted">No cameras in this view.</Card>
      ) : (
        <div className={`grid gap-4 ${layout === "2x2" ? "md:grid-cols-2" : "mx-auto max-w-5xl"}`}>
          {shown.map((c) => (
            // Each tile is an independent player: one failing feed does not affect the others.
            <LivePlayer
              key={c.id}
              cameraId={c.id}
              name={c.name}
              location={c.location_label}
              privacy={c.privacy_mode}
            />
          ))}
        </div>
      )}

      {filtered.length > 0 && (
        <Card className="mt-4 flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
          <span className="text-muted tabular-nums">
            Showing {current * perPage + 1}–{current * perPage + shown.length} of {filtered.length}{" "}
            {filtered.length === 1 ? "camera" : "cameras"}
          </span>
          {pages > 1 && (
            <span className="flex gap-2">
              <Button variant="secondary" disabled={current === 0} onClick={() => setPage(current - 1)}>
                <ChevronLeft className="size-4" aria-hidden="true" />
                Previous
              </Button>
              <Button variant="secondary" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
                Next
                <ChevronRight className="size-4" aria-hidden="true" />
              </Button>
            </span>
          )}
        </Card>
      )}
    </>
  );
}
