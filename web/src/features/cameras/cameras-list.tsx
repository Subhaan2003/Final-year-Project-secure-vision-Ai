"use client";

import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Card, PageHeader, tableClass, tbodyClass, tdClass, thClass, theadClass } from "@/components/ui/card";
import { SelectField } from "@/components/ui/field";
import { primaryLink, textLink } from "@/components/ui/link-styles";
import { SkeletonRows } from "@/components/ui/spinner";
import { propertiesQuery } from "@/features/properties/queries";
import { camerasApi } from "@/lib/api/endpoints/cameras";
import type { Camera, CameraStatus } from "@/lib/api/types";
import { errorMessage } from "@/lib/format";
import { CAMERA_STATUS_POLL_MS, CameraStatusBadge } from "./camera-parts";

export function CameraTable({ cameras, showProperty = true }: { cameras: Camera[]; showProperty?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className={tableClass}>
        <thead className={theadClass}>
          <tr>
            <th scope="col" className={thClass}>Camera</th>
            <th scope="col" className={thClass}>Location</th>
            {showProperty && <th scope="col" className={thClass}>Property</th>}
            <th scope="col" className={thClass}>Status</th>
            <th scope="col" className={thClass}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className={tbodyClass}>
          {cameras.map((c) => (
            <tr key={c.id} className="hover:bg-surface-raised">
              <td className={tdClass}>
                <Link href={`/homeowner/cameras/${c.id}`} className="font-medium text-text hover:text-accent hover:underline">
                  {c.name}
                </Link>
              </td>
              <td className={tdClass}>{c.location_label ?? <span className="text-text-muted">Not set</span>}</td>
              {showProperty && <td className={`${tdClass} text-text-muted`}>{c.property_name}</td>}
              <td className={tdClass}>
                <CameraStatusBadge camera={c} />
              </td>
              <td className={`${tdClass} text-right`}>
                <Link href={`/homeowner/cameras/${c.id}`} className={textLink} aria-label={`Manage ${c.name}`}>
                  Manage
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Cameras that need the Homeowner's attention (PID04 footer notice). */
function AttentionNotice({ cameras }: { cameras: Camera[] }) {
  // Cameras in privacy mode are off on purpose, so they do not need attention.
  const down = cameras.filter((c) => c.status !== "online" && !c.privacy_mode);
  if (down.length === 0) return null;
  return (
    <Alert tone="warning" title="Needs attention" className="mt-4">
      {down.map((c) => c.name).join(", ")} {down.length === 1 ? "is" : "are"} not streaming. Open the
      camera to see why and test the connection.
    </Alert>
  );
}

/** CM-01 / CM-04: the Homeowner's cameras with live status. */
export function CamerasList() {
  const params = useSearchParams();
  const [propertyId, setPropertyId] = useState(params.get("property_id") ?? "");
  const [status, setStatus] = useState<CameraStatus | "privacy" | "">("");
  const notice = params.get("removed") === "1" ? "Camera removed." : null;
  const properties = useQuery(propertiesQuery);
  const cameras = useQuery({
    queryKey: ["cameras", { propertyId }],
    queryFn: () => camerasApi.list(propertyId || undefined),
    // Status changes (camera unreachable / reconnected) show up without a reload.
    refetchInterval: CAMERA_STATUS_POLL_MS,
  });

  const noProperties = properties.data?.length === 0;
  const addHref = propertyId
    ? `/homeowner/cameras/new?property_id=${encodeURIComponent(propertyId)}`
    : "/homeowner/cameras/new";
  const shown =
    cameras.data?.filter((c) =>
      !status ? true : status === "privacy" ? c.privacy_mode : !c.privacy_mode && c.status === status,
    ) ?? [];
  const online = cameras.data?.filter((c) => c.status === "online" && !c.privacy_mode).length ?? 0;

  return (
    <>
      <PageHeader
        title="Cameras"
        description="Manage your connected IP and RTSP cameras. Addresses and passwords never leave the server."
        actions={
          !noProperties && (
            <Link href={addHref} className={primaryLink}>
              <Plus className="size-4" aria-hidden="true" />
              Add camera
            </Link>
          )
        }
      />
      {notice && (
        <Alert tone="success" className="mb-6">
          {notice}
        </Alert>
      )}
      {noProperties ? (
        <Card className="text-center">
          <p className="font-medium">Add a property first</p>
          <p className="mt-1 text-sm text-text-muted">Every camera belongs to one of your properties.</p>
          <Link href="/homeowner/properties/new" className={`${primaryLink} mt-4`}>
            Add property
          </Link>
        </Card>
      ) : (
        <>
          <Card flush>
            <div className="flex flex-wrap gap-4 border-b border-border p-4">
              <SelectField
                label="Property"
                className="w-56"
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
              >
                <option value="">All properties</option>
                {properties.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="Status"
                className="w-44"
                value={status}
                onChange={(e) => setStatus(e.target.value as CameraStatus | "privacy" | "")}
              >
                <option value="">All statuses</option>
                <option value="online">Online</option>
                <option value="offline">Offline</option>
                <option value="error">Error</option>
                <option value="privacy">Privacy mode</option>
              </SelectField>
            </div>
            {cameras.isPending && <SkeletonRows />}
            {cameras.isError && (
              <Alert tone="error" className="m-4">
                {errorMessage(cameras.error)}
              </Alert>
            )}
            {cameras.data && shown.length === 0 && (
              <p className="p-8 text-center text-sm text-text-muted">
                {cameras.data.length === 0 ? (
                  <>
                    <span className="block font-medium text-text">No cameras yet</span>
                    <span className="mt-1 block">Connect an IP or RTSP camera to start monitoring.</span>
                    <Link href={addHref} className={`${primaryLink} mt-4`}>
                      <Plus className="size-[18px]" aria-hidden="true" />
                      Add your first camera
                    </Link>
                  </>
                ) : (
                  "No cameras match your filters."
                )}
              </p>
            )}
            {shown.length > 0 && <CameraTable cameras={shown} />}
            {cameras.data && cameras.data.length > 0 && (
              <p className="flex flex-wrap justify-between gap-2 border-t border-border px-4 py-3 text-xs text-text-muted tabular-nums">
                <span>
                  {cameras.data.length} {cameras.data.length === 1 ? "camera" : "cameras"} · {online} online
                </span>
                <span>Compatible IP / RTSP streams only</span>
              </p>
            )}
          </Card>
          {cameras.data && <AttentionNotice cameras={cameras.data} />}
        </>
      )}
    </>
  );
}

/** Cameras section on a property's page. */
export function PropertyCameras({ propertyId }: { propertyId: string }) {
  const cameras = useQuery({
    queryKey: ["cameras", { propertyId }],
    queryFn: () => camerasApi.list(propertyId),
    refetchInterval: CAMERA_STATUS_POLL_MS,
  });
  return (
    <Card flush>
      <div className="flex items-center justify-between border-b border-border p-4">
        <h2 className="text-lg font-semibold">Cameras at this property</h2>
        <Link
          href={`/homeowner/cameras/new?property_id=${encodeURIComponent(propertyId)}`}
          className={primaryLink}
        >
          <Plus className="size-4" aria-hidden="true" />
          Add camera
        </Link>
      </div>
      {cameras.isPending && <SkeletonRows rows={2} />}
      {cameras.isError && (
        <Alert tone="error" className="m-4">
          {errorMessage(cameras.error)}
        </Alert>
      )}
      {cameras.data?.length === 0 && (
        <div className="p-8 text-center text-sm text-text-muted">
          <p className="font-medium text-text">No cameras at this property yet</p>
          <Link
            href={`/homeowner/cameras/new?property_id=${encodeURIComponent(propertyId)}`}
            className={`${primaryLink} mt-4`}
          >
            Add your first camera
          </Link>
        </div>
      )}
      {cameras.data && cameras.data.length > 0 && (
        <CameraTable cameras={cameras.data} showProperty={false} />
      )}
    </Card>
  );
}
