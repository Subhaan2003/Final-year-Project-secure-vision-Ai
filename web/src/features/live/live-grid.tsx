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
import { PillTabs } from "@/components/ui/pill-tabs";
import { Skeleton } from "@/components/ui/spinner";
import { CAMERA_STATUS_POLL_MS } from "@/features/cameras/camera-parts";
import { propertiesQuery } from "@/features/properties/queries";
import { camerasApi } from "@/lib/api/endpoints/cameras";
import { errorMessage } from "@/lib/format";
import { LivePlayer } from "./live-player";

export type GridLayout = "1x1" | "2x2";
export const FEEDS_PER_PAGE: Record<GridLayout, number> = { "1x1": 1, "2x2": 4 };
type Tab = "all" | "online" | "offline";
const ALL_LOCATIONS = "__all__";
const NO_LOCATION = "No location";

/** Video-tile placeholders while the camera list loads (DESIGN.md 7.3). */
function GridSkeleton() {
  return (
    <div role="status" className="grid gap-4 sm:grid-cols-2">
      <span className="sr-only">Loading…</span>
      {[0, 1].map((i) => (
        <Skeleton key={i} className="aspect-video w-full rounded-[var(--radius-card)]" />
      ))}
    </div>
  );
}

/** LM-02 (PID03): live grid with 1x1 and 2x2 layouts, up to 4 feeds at once. */
export function LiveGrid({
  layout,
  onLayoutChange,
}: {
  layout: GridLayout;
  onLayoutChange: (layout: GridLayout) => void;
}) {
  const [tab, setTab] = useState<Tab>("all");
  // DESIGN.md 7.1: group cameras by their location label (CM-07).
  const [location, setLocation] = useState<string>(ALL_LOCATIONS);
  const [propertyId, setPropertyId] = useState("");
  const [page, setPage] = useState(0);
  const properties = useQuery(propertiesQuery);
  const cameras = useQuery({
    queryKey: ["cameras", { propertyId }],
    queryFn: () => camerasApi.list(propertyId || undefined),
    refetchInterval: CAMERA_STATUS_POLL_MS,
  });

  if (cameras.isPending) return <GridSkeleton />;
  if (cameras.isError) return <Alert tone="error">{errorMessage(cameras.error)}</Alert>;

  const locations = [...new Set(cameras.data.map((c) => c.location_label ?? NO_LOCATION))].sort((a, b) =>
    a === NO_LOCATION ? 1 : b === NO_LOCATION ? -1 : a.localeCompare(b),
  );
  const activeLocation = location === ALL_LOCATIONS || locations.includes(location) ? location : ALL_LOCATIONS;
  const all = cameras.data.filter(
    (c) => activeLocation === ALL_LOCATIONS || (c.location_label ?? NO_LOCATION) === activeLocation,
  );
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
        <div className="flex flex-col gap-2">
          <PillTabs
            label="Show cameras"
            value={tab}
            onChange={(t) => {
              setTab(t);
              setPage(0);
            }}
            options={[
              { value: "all", label: `All cameras (${counts.all})` },
              { value: "online", label: `Online (${counts.online})` },
              { value: "offline", label: `Not live (${counts.offline})` },
            ]}
          />
          {locations.length > 1 && (
            <PillTabs
              label="Location"
              value={activeLocation}
              onChange={(l) => {
                setLocation(l);
                setPage(0);
              }}
              options={[
                { value: ALL_LOCATIONS, label: "All locations" },
                ...locations.map((l) => ({ value: l, label: l })),
              ]}
            />
          )}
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
          <p className="mt-1 text-sm text-text-muted">Live feeds appear here once you add a camera.</p>
          <Link href="/homeowner/cameras/new" className={`${primaryLink} mt-4`}>
            Add your first camera
          </Link>
        </Card>
      ) : shown.length === 0 ? (
        <Card className="text-center text-sm text-text-muted">No cameras in this view.</Card>
      ) : (
        <div className={`grid gap-4 ${layout === "2x2" ? "sm:grid-cols-2" : "mx-auto max-w-5xl"}`}>
          {shown.map((c) => (
            // Each tile is an independent player: one failing feed does not affect the others.
            <LivePlayer
              key={c.id}
              cameraId={c.id}
              name={c.name}
              location={c.location_label}
              privacy={c.privacy_mode}
              reason={c.error_reason}
              unsupportedCodec={c.unsupported_codec}
            />
          ))}
        </div>
      )}

      {filtered.length > 0 && (
        <Card className="mt-4 flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
          <span className="text-text-muted tabular-nums">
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
