"use client";

import { useQuery } from "@tanstack/react-query";
import { Archive, Database, HardDrive, Server } from "lucide-react";
import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Card, PageHeader, tableClass, tbodyClass, tdClass, thClass, theadClass } from "@/components/ui/card";
import { RelativeTime } from "@/components/ui/relative-time";
import { Skeleton } from "@/components/ui/spinner";
import { insightsApi } from "@/lib/api/endpoints/insights";
import type { HealthState } from "@/lib/api/preview-types";
import { errorMessage } from "@/lib/format";
import { HealthBadge } from "./common";

function ServiceCard({
  icon,
  title,
  state,
  stateLabel,
  message,
  children,
}: {
  icon: ReactNode;
  title: string;
  state: HealthState;
  stateLabel?: string;
  message?: string | null;
  children: ReactNode;
}) {
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[15px] font-medium">
          {icon}
          {title}
        </h2>
        <HealthBadge state={state} label={stateLabel} />
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">{children}</dl>
      {message && <p className="mt-3 text-xs text-text">{message}</p>}
    </Card>
  );
}

const Item = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <dt className="text-xs text-text-muted">{label}</dt>
    <dd className="mt-0.5 font-mono text-text tabular-nums">{children}</dd>
  </div>
);

const REFRESH_MS = 15_000;
const NotReported = () => <span className="font-sans text-text-muted">Not reported</span>;

/** DR-04 (Administrator): API, database, daily cleanup and each on-premises machine. Measured values only. */
export function SystemHealthScreen() {
  const health = useQuery({ queryKey: ["system-health"], queryFn: insightsApi.systemHealth, refetchInterval: REFRESH_MS, staleTime: 0 });
  // Its own request, so it also says something when the database is down.
  const ping = useQuery({
    queryKey: ["api-ping"],
    queryFn: ({ signal }) => insightsApi.pingApi(signal),
    refetchInterval: REFRESH_MS,
    staleTime: 0,
  });
  const h = health.data;
  return (
    <>
      <PageHeader
        title="System health"
        description="Status of the cloud services and of the machines in each home."
      />
      {health.isError && (
        <Alert tone="error" className="mb-4">
          {errorMessage(health.error)}
          {ping.data !== undefined && !ping.isError && ` The application server itself answers (${ping.data} ms).`}
        </Alert>
      )}
      {health.isPending && (
        <div role="status" className="grid gap-4 md:grid-cols-2">
          <span className="sr-only">Loading…</span>
          <Skeleton className="h-36 rounded-[var(--radius-card)]" />
          <Skeleton className="h-36 rounded-[var(--radius-card)]" />
        </div>
      )}
      {h && (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <ServiceCard
              icon={<Server className="size-[18px] text-text-muted" aria-hidden="true" />}
              title="Application server"
              state={ping.isError ? "down" : ping.data === undefined ? "unknown" : "healthy"}
              stateLabel={ping.isPending ? "Checking…" : undefined}
            >
              <Item label="Answer time to this browser">{ping.data === undefined || ping.isError ? "–" : `${ping.data} ms`}</Item>
              <Item label="Version">{h.api_version}</Item>
            </ServiceCard>
            <ServiceCard icon={<Database className="size-[18px] text-text-muted" aria-hidden="true" />} title="Database" state={h.database.state}>
              <Item label="Response time">{h.database.response_ms} ms</Item>
              <Item label="Connections">
                {h.database.connections} / {h.database.max_connections}
              </Item>
            </ServiceCard>
            <ServiceCard
              icon={<Archive className="size-[18px] text-text-muted" aria-hidden="true" />}
              title="Daily evidence cleanup"
              state={h.cleanup.state}
              stateLabel={!h.cleanup.enabled ? "Off" : h.cleanup.last_run_at === null ? "Never run" : undefined}
              message={h.cleanup.message}
            >
              <Item label="Last run">
                {h.cleanup.last_run_at ? <RelativeTime iso={h.cleanup.last_run_at} /> : <span className="font-sans text-text-muted">Never</span>}
              </Item>
              <Item label="Files deleted then">{h.cleanup.files_deleted ?? "–"}</Item>
              {h.cleanup.last_success_at !== h.cleanup.last_run_at && (
                <Item label="Last success">
                  {h.cleanup.last_success_at ? (
                    <RelativeTime iso={h.cleanup.last_success_at} />
                  ) : (
                    <span className="font-sans text-text-muted">Never</span>
                  )}
                </Item>
              )}
            </ServiceCard>
          </div>

          <Card flush className="mt-6">
            <h2 className="flex items-center gap-2 border-b border-border px-4 py-3 text-[15px] font-medium">
              <HardDrive className="size-[18px] text-text-muted" aria-hidden="true" />
              On-premises processing machines
            </h2>
            {h.machines.length === 0 ? (
              <p className="p-6 text-center text-sm text-text-muted">No machines registered yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className={tableClass}>
                  <thead className={theadClass}>
                    <tr>
                      <th scope="col" className={thClass}>Machine</th>
                      <th scope="col" className={thClass}>Homeowner</th>
                      <th scope="col" className={thClass}>Status</th>
                      <th scope="col" className={thClass}>Last contact</th>
                      <th scope="col" className={thClass}>Cameras online</th>
                      <th scope="col" className={thClass}>Version</th>
                    </tr>
                  </thead>
                  <tbody className={tbodyClass}>
                    {h.machines.map((m) => (
                      <tr key={m.id}>
                        <td className={tdClass}>
                          <span className="block font-medium text-text">{m.name}</span>
                          <span className="block text-xs text-text-muted">{m.property_name}</span>
                          {m.message && <span className="mt-1 block text-xs text-text">{m.message}</span>}
                        </td>
                        <td className={`${tdClass} text-text-muted`}>{m.owner_name}</td>
                        <td className={tdClass}>
                          <HealthBadge state={m.state} label={m.last_contact_at === null ? "Never seen" : undefined} />
                        </td>
                        <td className={`${tdClass} text-text-muted`}>
                          {m.last_contact_at ? <RelativeTime iso={m.last_contact_at} /> : "Never"}
                        </td>
                        <td className={`${tdClass} font-mono`}>
                          {m.cameras_online} / {m.cameras_total}
                        </td>
                        <td className={`${tdClass} font-mono text-text-muted`}>{m.software_version ?? <NotReported />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <p className="mt-4 text-xs text-text-muted">
            Checked <RelativeTime iso={h.checked_at} />. Refreshes every 15 seconds.
          </p>
        </>
      )}
    </>
  );
}
