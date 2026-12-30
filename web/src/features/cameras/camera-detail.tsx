"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { primaryLink, secondaryLink } from "@/components/ui/link-styles";
import { RelativeTime } from "@/components/ui/relative-time";
import { LoadingState } from "@/components/ui/spinner";
import { camerasApi } from "@/lib/api/endpoints/cameras";
import { ApiError } from "@/lib/api/errors";
import type { Camera } from "@/lib/api/types";
import { errorMessage, formatDateTime, formatRelative } from "@/lib/format";
import { CameraDetailsForm, UpdateConnectionForm } from "./camera-edit";
import { CAMERA_STATUS_POLL_MS, CameraStatusBadge, CameraTestBadge, errorReasonText } from "./camera-parts";
import { CameraTestPanel } from "./camera-test-panel";
import { PrivacyCard } from "./privacy-card";

type Mode = "view" | "edit" | "credentials";
type Notice = { tone: "success" | "error"; text: string } | null;

/**
 * A camera's page: details, edit, replace credentials, remove (CM-02).
 * Shows no RTSP URL or credentials — the API never sends them.
 */
export function CameraDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const added = useSearchParams().get("added") === "1";
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("view");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [notice, setNotice] = useState<Notice>(
    added ? { tone: "success", text: "Camera added." } : null,
  );
  const camera = useQuery({
    queryKey: ["cameras", id],
    queryFn: () => camerasApi.get(id),
    // Poll while the on-premises machine is testing the camera (CM-03).
    // Poll fast while a test runs; otherwise keep the status current (CM-04).
    refetchInterval: (query) =>
      query.state.data?.last_test?.status === "pending" ||
      query.state.data?.connection_change?.status === "pending"
        ? 1000
        : CAMERA_STATUS_POLL_MS,
  });

  const saved = (text: string) => async (updated: Camera) => {
    queryClient.setQueryData(["cameras", id], updated);
    await queryClient.invalidateQueries({ queryKey: ["cameras"], exact: false });
    setMode("view");
    setNotice({ tone: "success", text });
  };

  const remove = useMutation({
    mutationFn: () => camerasApi.remove(id),
    onSuccess: async () => {
      // Refresh camera lists, but not this (now deleted) camera's own query,
      // which would otherwise be refetched and 404 before we navigate away.
      await queryClient.invalidateQueries({
        queryKey: ["cameras"],
        predicate: (query) => query.queryKey[1] !== id,
      });
      router.push("/homeowner/cameras?removed=1");
    },
    onError: (error) => {
      setConfirmRemove(false);
      setNotice({ tone: "error", text: errorMessage(error) });
    },
  });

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
      <Link href="/homeowner/cameras" className="text-sm font-medium text-accent hover:underline">
        ← Cameras
      </Link>
      <div className="mt-2">
        <PageHeader
          title={c.name}
          description={[c.location_label, c.property_name].filter(Boolean).join(" · ")}
          actions={
            mode === "view" && (
              <>
                <Button variant="secondary" onClick={() => setMode("edit")}>
                  Edit camera
                </Button>
                <Link href={`/homeowner/cameras/${id}/ai`} className={secondaryLink}>
                  AI settings
                </Link>
                {!c.privacy_mode && (
                  <Link href={`/homeowner/live/${id}`} className={primaryLink}>
                    Open live view
                  </Link>
                )}
                <Button variant="secondary" onClick={() => setMode("credentials")}>
                  Update connection details
                </Button>
              </>
            )
          }
        />
      </div>
      {notice && (
        <Alert tone={notice.tone} className="mb-6">
          {notice.text}
        </Alert>
      )}

      {c.connection_change && (
        <Alert
          tone={
            c.connection_change.status === "applied"
              ? "success"
              : c.connection_change.status === "rejected"
                ? "error"
                : "info"
          }
          title={
            c.connection_change.status === "pending"
              ? "Testing new connection details"
              : c.connection_change.status === "applied"
                ? "Connection details updated"
                : "Connection details not changed"
          }
          className="mb-6"
        >
          {c.connection_change.message}
        </Alert>
      )}
      <div className="grid max-w-5xl gap-6 lg:grid-cols-2">
        <Card>
          {mode === "edit" && (
            <CameraDetailsForm camera={c} onSaved={saved("Changes saved.")} onCancel={() => setMode("view")} />
          )}
          {mode === "credentials" && (
            <UpdateConnectionForm
              camera={c}
              onSubmitted={async (updated) => {
                queryClient.setQueryData(["cameras", id], updated);
                setNotice(null);
                setMode("view");
              }}
              onCancel={() => setMode("view")}
            />
          )}
          {mode === "view" && (
            <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-3 text-sm">
              <dt className="text-text-muted">Name</dt>
              <dd>{c.name}</dd>
              <dt className="text-text-muted">Location</dt>
              <dd>{c.location_label ?? <span className="text-text-muted">Not set</span>}</dd>
              <dt className="text-text-muted">Property</dt>
              <dd>
                <Link href={`/homeowner/properties/${c.property_id}`} className="text-accent hover:underline">
                  {c.property_name}
                </Link>
              </dd>
              <dt className="text-text-muted">Status</dt>
              <dd>
                <CameraStatusBadge camera={c} />
              </dd>
              <dt className="text-text-muted">Last seen</dt>
              <dd>
                {c.last_seen_at ? (
                  <>
                    {c.status === "online" ? "Now (streaming)" : formatRelative(c.last_seen_at)}
                    {c.status !== "online" && (
                      <span className="block font-mono text-xs text-text-muted tabular-nums">
                        {formatDateTime(c.last_seen_at)}
                      </span>
                    )}
                  </>
                ) : (
                  "Never"
                )}
              </dd>
              {c.error_reason && (
                <>
                  <dt className="text-text-muted">Problem</dt>
                  <dd>
                    <span className="font-medium">{errorReasonText[c.error_reason].title}</span>
                    <span className="block text-xs text-text-muted">{errorReasonText[c.error_reason].help}</span>
                  </dd>
                </>
              )}
              <dt className="text-text-muted">AI features</dt>
              <dd>
                {Object.values(c.ai_features).filter(Boolean).length} of 4 on ·{" "}
                <Link href={`/homeowner/cameras/${id}/ai`} className="text-accent hover:underline">
                  Change
                </Link>
              </dd>
              <dt className="text-text-muted">Connection details</dt>
              <dd>{c.has_credentials ? "Saved securely (hidden)" : "Missing"}</dd>
              <dt className="text-text-muted">Connection test</dt>
              <dd>
                <CameraTestBadge test={c.last_test} />
              </dd>
              <dt className="text-text-muted">Added</dt>
              <dd>
                <RelativeTime iso={c.created_at} />
              </dd>
              <dt className="text-text-muted">Last changed</dt>
              <dd>
                <RelativeTime iso={c.updated_at} />
              </dd>
            </dl>
          )}
        </Card>

        <CameraTestPanel camera={c} />

        <PrivacyCard camera={c} />

        <Card>
          <h2 className="text-lg font-semibold">Remove camera</h2>
          <p className="mt-1 text-sm text-text-muted">
            The camera is removed from your account and its stored connection details, zones, snapshots and
            clips are deleted. Past events stay in your event history.
          </p>
          <Button variant="danger" className="mt-4" onClick={() => setConfirmRemove(true)}>
            Remove camera
          </Button>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmRemove}
        title={`Remove ${c.name}?`}
        confirmLabel="Remove"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmRemove(false)}
      >
        Its zones, snapshots and clips are deleted. This cannot be undone. You can add the camera again later.
      </ConfirmDialog>
    </>
  );
}
