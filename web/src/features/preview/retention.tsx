"use client";

import { useQuery } from "@tanstack/react-query";
import { Archive } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Card, PageHeader } from "@/components/ui/card";
import { SkeletonRows } from "@/components/ui/spinner";
import { insightsApi } from "@/lib/api/endpoints/insights";
import { errorMessage, formatDate } from "@/lib/format";

/** EE-08: evidence retention (30 days by default), shown in the Homeowner's settings. */
export function RetentionScreen() {
  const info = useQuery({ queryKey: ["retention"], queryFn: insightsApi.retention, staleTime: 0 });
  return (
    <>
      <PageHeader title="Evidence retention" description="How long snapshots and clips are kept." />
      {info.isPending && <SkeletonRows rows={3} />}
      {info.isError && <Alert tone="error">{errorMessage(info.error)}</Alert>}
      {info.data && (
        <div className="max-w-2xl space-y-6">
          <Card>
            <h2 className="flex items-center gap-2 text-[15px] font-medium">
              <Archive className="size-[18px] text-text-muted" aria-hidden="true" />
              Retention period
            </h2>
            <p className="mt-3 font-mono text-3xl font-semibold text-text tabular-nums">{info.data.retention_days} days</p>
            <p className="mt-1 text-sm text-text-muted">
              A daily cleanup deletes snapshots and clips that are older than this. Their events and incidents stay. The
              default is 30 days. Only the Administrator can change it (Platform settings).
            </p>
            <dl className="mt-5 grid gap-4 border-t border-border pt-5 sm:grid-cols-3">
              <div>
                <dt className="text-xs text-text-muted">Snapshots and clips kept now</dt>
                <dd className="mt-1 font-mono text-lg font-semibold text-text tabular-nums">{info.data.total_items}</dd>
              </div>
              <div>
                <dt className="text-xs text-text-muted">Oldest one</dt>
                <dd className="mt-1 text-sm text-text">{info.data.oldest_at ? formatDate(info.data.oldest_at) : "None"}</dd>
              </div>
              <div>
                <dt className="text-xs text-text-muted">Time is over within 7 days</dt>
                <dd className="mt-1 font-mono text-lg font-semibold text-text tabular-nums">{info.data.expiring_soon}</dd>
              </div>
            </dl>
          </Card>
          <Alert tone="info" title="Keep what you need">
            Each event and incident shows until when its evidence is kept. Download it from the event&apos;s page before
            that. Incidents keep their notes and history, but their evidence is deleted too, also when they are still open.
          </Alert>
        </div>
      )}
    </>
  );
}
