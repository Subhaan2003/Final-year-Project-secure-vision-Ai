"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/card";
import { LoadingState } from "@/components/ui/spinner";
import { camerasApi } from "@/lib/api/endpoints/cameras";
import { ApiError } from "@/lib/api/errors";
import { errorMessage } from "@/lib/format";
import { LivePlayer } from "./live-player";

/** LM-01: single-camera live view. */
export function LiveView() {
  const { id } = useParams<{ id: string }>();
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
      <Link href={`/homeowner/cameras/${id}`} className="text-sm font-medium text-accent hover:underline">
        ← {c.name}
      </Link>
      <div className="mt-2">
        <PageHeader
          title={`Live: ${c.name}`}
          description={[c.location_label, c.property_name].filter(Boolean).join(" · ")}
        />
      </div>
      <div className="max-w-5xl">
        <LivePlayer key={c.id} cameraId={c.id} name={c.name} location={c.location_label} privacy={c.privacy_mode} reason={c.error_reason} unsupportedCodec={c.unsupported_codec} />
        <p className="mt-3 text-xs text-text-muted">
          Video is streamed securely from your home. Your browser never receives the camera&apos;s address
          or password. Audio is off.
        </p>
      </div>
    </>
  );
}
