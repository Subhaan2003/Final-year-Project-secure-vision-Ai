"use client";

import { useQuery } from "@tanstack/react-query";
import { Database, HardDrive, Server } from "lucide-react";
import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Card, tableClass, tbodyClass, tdClass, thClass, theadClass } from "@/components/ui/card";
import { RelativeTime } from "@/components/ui/relative-time";
import { Skeleton } from "@/components/ui/spinner";
import { insightsApi } from "@/lib/api/endpoints/preview";
import type { HealthState } from "@/lib/api/preview-types";
import { errorMessage } from "@/lib/format";
import { HealthBadge, PreviewHeader } from "./common";

function ServiceCard({ icon, title, state, children }: { icon: ReactNode; title: string; state: HealthState; children: ReactNode }) {
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[15px] font-medium">
          {icon}
          {title}
        </h2>
        <HealthBadge state={state} />
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">{children}</dl>
    </Card>
  );
}

const Item = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <dt className="text-xs text-text-muted">{label}</dt>
    <dd className="mt-0.5 font-mono text-text tabular-nums">{children}</dd>
  </div>
);

/** DR-04 (Administrator): backend API, database and each on-premises processing machine. */
export function SystemHealthScreen() {
  const health = useQuery({ queryKey: ["system-health"], queryFn: insightsApi.systemHealth, refetchInterval: 15_000 });
  const h = health.data;
  return (
    <>
      <PreviewHeader
        sprint="6"
        title="System health"
        description="Status of the cloud services and the machines in each home. Video never reaches the cloud."
      />
      {health.isError && <Alert tone="error">{errorMessage(health.error)}</Alert>}
      {health.isPending && (
        <div role="status" className="grid gap-4 md:grid-cols-2">
          <span className="sr-only">Loading…</span>
          <Skeleton className="h-36 rounded-[var(--radius-card)]" />
          <Skeleton className="h-36 rounded-[var(--radius-card)]" />
        </div>
      )}
      {h && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <ServiceCard icon={<Server className="size-[18px] text-text-muted" aria-hidden="true" />} title="Backend API" state={h.api.state}>
              <Item label="Response time">{h.api.response_ms} ms</Item>
              <Item label="Version">{h.api.version}</Item>
            </ServiceCard>
            <ServiceCard icon={<Database className="size-[18px] text-text-muted" aria-hidden="true" />} title="Database" state={h.database.state}>
              <Item label="Response time">{h.database.response_ms} ms</Item>
              <Item label="Connections">
                {h.database.connections} / {h.database.max_connections}
              </Item>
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
                      <th scope="col" className={thClass}>Last heartbeat</th>
                      <th scope="col" className={thClass}>Cameras streaming</th>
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
                          <HealthBadge state={m.state} />
                        </td>
                        <td className={`${tdClass} text-text-muted`}>
                          <RelativeTime iso={m.last_heartbeat_at} />
                        </td>
                        <td className={`${tdClass} font-mono`}>
                          {m.cameras_streaming} / {m.cameras_total}
                        </td>
                        <td className={`${tdClass} font-mono text-text-muted`}>{m.software_version}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <p className="mt-4 text-xs text-text-muted">
            Checked <RelativeTime iso={h.checked_at} />. Refreshes every 15 seconds. Values are simulated in mock mode.
          </p>
        </>
      )}
    </>
  );
}
