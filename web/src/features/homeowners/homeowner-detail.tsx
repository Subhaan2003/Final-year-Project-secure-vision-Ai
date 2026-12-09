"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { RelativeTime } from "@/components/ui/relative-time";
import { LoadingState } from "@/components/ui/spinner";
import { AuditLogTable } from "@/features/audit/audit-log-table";
import { homeownersApi } from "@/lib/api/endpoints/homeowners";
import { ApiError } from "@/lib/api/errors";
import type { Homeowner } from "@/lib/api/types";
import { errorMessage, formatDateTime } from "@/lib/format";
import { HomeownerForm } from "./homeowner-form";
import { HomeownerStatusBadges } from "./status-badge";

type Notice = { tone: "success" | "error"; text: string } | null;

/** UP-02: view, edit and deactivate a Homeowner; audit trail for the account. */
export function HomeownerDetail() {
  const { id } = useParams<{ id: string }>();
  const created = useSearchParams().get("created") === "1";
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<"deactivate" | "reactivate" | "reset2fa" | null>(null);
  const [notice, setNotice] = useState<Notice>(
    created ? { tone: "success", text: "Homeowner created. A set-password email has been sent." } : null,
  );

  const homeowner = useQuery({ queryKey: ["homeowners", id], queryFn: () => homeownersApi.get(id) });

  const refresh = (updated?: Homeowner) => {
    if (updated) queryClient.setQueryData(["homeowners", id], updated);
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: ["homeowners"] }),
      queryClient.invalidateQueries({ queryKey: ["audit-log"] }),
    ]);
  };

  const deactivate = useMutation({
    mutationFn: () => homeownersApi.deactivate(id),
    onSuccess: async (updated) => {
      setConfirm(null);
      setNotice({ tone: "success", text: "Account deactivated. The Homeowner has been signed out." });
      await refresh(updated);
    },
    onError: (error) => {
      setConfirm(null);
      setNotice({ tone: "error", text: errorMessage(error) });
    },
  });

  const reactivate = useMutation({
    mutationFn: () => homeownersApi.reactivate(id),
    onSuccess: async (updated) => {
      setConfirm(null);
      setNotice({
        tone: "success",
        text:
          updated.status === "invited"
            ? "Account reactivated. The Homeowner still needs to set a password; resend the link if needed."
            : "Account reactivated. The Homeowner can sign in again.",
      });
      await refresh(updated);
    },
    onError: (error) => {
      setConfirm(null);
      setNotice({ tone: "error", text: errorMessage(error) });
    },
  });

  const reset2fa = useMutation({
    mutationFn: () => homeownersApi.resetTwoFactor(id),
    onSuccess: async (updated) => {
      setConfirm(null);
      setNotice({
        tone: "success",
        text: "Two-factor authentication has been reset. The Homeowner can sign in with their password and set it up again.",
      });
      await refresh(updated);
    },
    onError: (error) => {
      setConfirm(null);
      setNotice({ tone: "error", text: errorMessage(error) });
    },
  });

  const sendLink = useMutation({
    mutationFn: () => homeownersApi.sendPasswordLink(id),
    onSuccess: async () => {
      setNotice({ tone: "success", text: "A new set-password link has been emailed." });
      await refresh();
    },
    onError: (error) => setNotice({ tone: "error", text: errorMessage(error) }),
  });

  if (homeowner.isPending) return <LoadingState />;
  if (homeowner.isError) {
    const missing = homeowner.error instanceof ApiError && homeowner.error.status === 404;
    return (
      <Alert tone="error" title={missing ? "Homeowner not found" : "Could not load this Homeowner"}>
        <Link href="/admin/homeowners" className="font-medium underline">
          Back to Homeowners
        </Link>
      </Alert>
    );
  }
  const h = homeowner.data;

  return (
    <>
      <Link href="/admin/homeowners" className="text-sm font-medium text-accent hover:underline">
        ← Homeowners
      </Link>
      <div className="mt-2">
        <PageHeader
          title={h.full_name}
          description={h.email}
          actions={
            !editing && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Edit details
              </Button>
            )
          }
        />
      </div>
      {notice && (
        <Alert tone={notice.tone} className="mb-6">
          {notice.text}
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <h2 className="mb-4 text-lg font-semibold">Details</h2>
          {editing ? (
            <HomeownerForm
              defaultValues={{ full_name: h.full_name, email: h.email, phone: h.phone }}
              submitLabel="Save changes"
              onSubmit={async (values) => {
                const updated = await homeownersApi.update(id, values);
                setEditing(false);
                setNotice({ tone: "success", text: "Changes saved." });
                await refresh(updated);
              }}
              secondaryAction={
                <Button variant="secondary" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              }
            />
          ) : (
            <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-3 text-sm">
              <dt className="text-text-muted">Full name</dt>
              <dd>{h.full_name}</dd>
              <dt className="text-text-muted">Email</dt>
              <dd>{h.email}</dd>
              <dt className="text-text-muted">Phone</dt>
              <dd>{h.phone}</dd>
              <dt className="text-text-muted">Status</dt>
              <dd>
                <HomeownerStatusBadges homeowner={h} />
              </dd>
              {h.locked_until && (
                <>
                  <dt className="text-text-muted">Locked until</dt>
                  <dd className="font-mono tabular-nums">{formatDateTime(h.locked_until)}</dd>
                </>
              )}
              <dt className="text-text-muted">Created</dt>
              <dd>
                <RelativeTime iso={h.created_at} />
              </dd>
            </dl>
          )}
        </Card>

        <Card>
          <h2 className="mb-4 text-lg font-semibold">Account</h2>
          <div className="space-y-4 text-sm">
            {h.status === "invited" && (
              <div>
                <p className="text-text-muted">
                  This Homeowner has not set a password yet. Set-password links expire after 15
                  minutes.
                </p>
                <Button
                  variant="secondary"
                  className="mt-2"
                  loading={sendLink.isPending}
                  onClick={() => sendLink.mutate()}
                >
                  Resend set-password link
                </Button>
              </div>
            )}
            {h.totp_enabled && (
              <div>
                <p className="text-text-muted">
                  Two-factor authentication is on. If the Homeowner lost their phone, reset it so
                  they can sign in with their password.
                </p>
                <Button variant="secondary" className="mt-2" onClick={() => setConfirm("reset2fa")}>
                  Reset two-factor authentication
                </Button>
              </div>
            )}
            {h.status !== "deactivated" && (
              <div>
                <p className="text-text-muted">
                  Deactivating signs the Homeowner out and blocks sign-in. You can reactivate the
                  account later.
                </p>
                <Button variant="danger" className="mt-2" onClick={() => setConfirm("deactivate")}>
                  Deactivate account
                </Button>
              </div>
            )}
            {h.status === "deactivated" && (
              <div>
                <p className="text-text-muted">
                  This account is deactivated. The Homeowner cannot sign in.
                </p>
                <Button className="mt-2" onClick={() => setConfirm("reactivate")}>
                  Reactivate account
                </Button>
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card className="mt-6">
        <h2 className="mb-2 text-lg font-semibold">Audit trail</h2>
        <AuditLogTable targetId={id} />
      </Card>

      <ConfirmDialog
        open={confirm === "deactivate"}
        title={`Deactivate ${h.full_name}?`}
        confirmLabel="Deactivate"
        tone="danger"
        loading={deactivate.isPending}
        onConfirm={() => deactivate.mutate()}
        onCancel={() => setConfirm(null)}
      >
        They will be signed out on all devices and will not be able to sign in until an
        Administrator reactivates the account.
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "reactivate"}
        title={`Reactivate ${h.full_name}?`}
        confirmLabel="Reactivate"
        loading={reactivate.isPending}
        onConfirm={() => reactivate.mutate()}
        onCancel={() => setConfirm(null)}
      >
        They will be able to sign in again with their existing password.
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "reset2fa"}
        title={`Reset two-factor authentication for ${h.full_name}?`}
        confirmLabel="Reset 2FA"
        tone="danger"
        loading={reset2fa.isPending}
        onConfirm={() => reset2fa.mutate()}
        onCancel={() => setConfirm(null)}
      >
        Only do this after confirming the Homeowner&apos;s identity. They will be able to sign in
        with just their password until they set up two-factor authentication again. This is written
        to the audit log.
      </ConfirmDialog>
    </>
  );
}
