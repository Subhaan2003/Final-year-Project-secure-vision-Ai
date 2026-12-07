"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Card, PageHeader } from "@/components/ui/card";
import { LoadingState } from "@/components/ui/spinner";
import { camerasApi } from "@/lib/api/endpoints/cameras";
import { ApiError } from "@/lib/api/errors";
import { errorMessage, formatDateTime } from "@/lib/format";
import { CameraTestBadge } from "./camera-parts";

/** A camera's page. Shows no RTSP URL or credentials — the API never sends them. */
export function CameraDetail() {
  const { id } = useParams<{ id: string }>();
  const added = useSearchParams().get("added") === "1";
  const [notice] = useState<string | null>(added ? "Camera added." : null);
  const camera = useQuery({ queryKey: ["cameras", id], queryFn: () => camerasApi.get(id) });

  if (camera.isPending) return <LoadingState />;
  if (camera.isError) {
    const missing = camera.error instanceof ApiError && camera.error.status === 404;
    return (
      <Alert tone="error" title={missing ? "Camera not found" : errorMessage(camera.error)}>
        <Link href="/homeowner/cameras" className="font-medium underline">
          Back to cameras
        </Link>
      </Alert>
    );
  }
  const c = camera.data;

  return (
    <>
      <Link href="/homeowner/cameras" className="text-sm font-medium text-brand-600 hover:underline">
        ← Cameras
      </Link>
      <div className="mt-2">
        <PageHeader title={c.name} description={c.property_name} />
      </div>
      {notice && (
        <Alert tone="success" className="mb-6">
          {notice}
        </Alert>
      )}
      <Card className="max-w-2xl">
        <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-3 text-sm">
          <dt className="text-muted">Name</dt>
          <dd>{c.name}</dd>
          <dt className="text-muted">Property</dt>
          <dd>
            <Link href={`/homeowner/properties/${c.property_id}`} className="text-brand-600 hover:underline">
              {c.property_name}
            </Link>
          </dd>
          <dt className="text-muted">Connection details</dt>
          <dd>{c.has_credentials ? "Saved securely (hidden)" : "Missing"}</dd>
          <dt className="text-muted">Connection test</dt>
          <dd>
            <CameraTestBadge test={c.last_test} />
          </dd>
          <dt className="text-muted">Added</dt>
          <dd>{formatDateTime(c.created_at)}</dd>
        </dl>
      </Card>
    </>
  );
}
