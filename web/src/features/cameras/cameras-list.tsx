"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Card, PageHeader, tableClass, tbodyClass, tdClass, thClass, theadClass } from "@/components/ui/card";
import { SelectField } from "@/components/ui/field";
import { LoadingState } from "@/components/ui/spinner";
import { primaryLink, textLink } from "@/components/ui/link-styles";
import { propertiesQuery } from "@/features/properties/queries";
import { camerasApi } from "@/lib/api/endpoints/cameras";
import type { Camera } from "@/lib/api/types";
import { errorMessage } from "@/lib/format";
import { CameraTestBadge } from "./camera-parts";

export function CameraTable({ cameras, showProperty = true }: { cameras: Camera[]; showProperty?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className={tableClass}>
        <thead className={theadClass}>
          <tr>
            <th scope="col" className={thClass}>Camera</th>
            {showProperty && <th scope="col" className={thClass}>Property</th>}
            <th scope="col" className={thClass}>Connection test</th>
            <th scope="col" className={thClass}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className={tbodyClass}>
          {cameras.map((c) => (
            <tr key={c.id} className="hover:bg-raised/60">
              <td className={tdClass}>
                <Link href={`/homeowner/cameras/${c.id}`} className="font-medium text-ink hover:text-link hover:underline">
                  {c.name}
                </Link>
              </td>
              {showProperty && <td className={`${tdClass} text-muted`}>{c.property_name}</td>}
              <td className={tdClass}>
                <CameraTestBadge test={c.last_test} />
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

/** CM-01: the Homeowner's cameras, filterable by property. */
export function CamerasList() {
  const params = useSearchParams();
  const [propertyId, setPropertyId] = useState(params.get("property_id") ?? "");
  const notice =
    params.get("removed") === "1" ? "Camera removed." : null;
  const properties = useQuery(propertiesQuery);
  const cameras = useQuery({
    queryKey: ["cameras", { propertyId }],
    queryFn: () => camerasApi.list(propertyId || undefined),
  });

  const noProperties = properties.data?.length === 0;
  const addHref = propertyId
    ? `/homeowner/cameras/new?property_id=${encodeURIComponent(propertyId)}`
    : "/homeowner/cameras/new";

  return (
    <>
      <PageHeader
        title="Cameras"
        description="Cameras are connected through the machine at your home. Their addresses and passwords never leave the server."
        actions={
          !noProperties && (
            <Link href={addHref} className={primaryLink}>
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
          <p className="mt-1 text-sm text-muted">Every camera belongs to one of your properties.</p>
          <Link href="/homeowner/properties/new" className={`${primaryLink} mt-4`}>
            Add property
          </Link>
        </Card>
      ) : (
        <Card flush>
          <div className="border-b border-line p-4">
            <SelectField
              label="Property"
              className="max-w-xs"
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
          </div>
          {cameras.isPending && <LoadingState />}
          {cameras.isError && (
            <Alert tone="error" className="m-4">
              {errorMessage(cameras.error)}
            </Alert>
          )}
          {cameras.data?.length === 0 && (
            <p className="p-8 text-center text-sm text-muted">No cameras yet.</p>
          )}
          {cameras.data && cameras.data.length > 0 && <CameraTable cameras={cameras.data} />}
        </Card>
      )}
    </>
  );
}

/** Cameras section on a property's page. */
export function PropertyCameras({ propertyId }: { propertyId: string }) {
  const cameras = useQuery({
    queryKey: ["cameras", { propertyId }],
    queryFn: () => camerasApi.list(propertyId),
  });
  return (
    <Card flush>
      <div className="flex items-center justify-between border-b border-line p-4">
        <h2 className="text-lg font-semibold">Cameras at this property</h2>
        <Link
          href={`/homeowner/cameras/new?property_id=${encodeURIComponent(propertyId)}`}
          className={primaryLink}
        >
          Add camera
        </Link>
      </div>
      {cameras.isPending && <LoadingState />}
      {cameras.isError && (
        <Alert tone="error" className="m-4">
          {errorMessage(cameras.error)}
        </Alert>
      )}
      {cameras.data?.length === 0 && (
        <p className="p-6 text-center text-sm text-muted">No cameras at this property yet.</p>
      )}
      {cameras.data && cameras.data.length > 0 && (
        <CameraTable cameras={cameras.data} showProperty={false} />
      )}
    </Card>
  );
}
