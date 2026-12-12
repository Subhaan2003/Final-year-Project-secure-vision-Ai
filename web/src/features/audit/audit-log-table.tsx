"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { tableClass, tbodyClass, tdClass, thClass, theadClass } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import { RelativeTime } from "@/components/ui/relative-time";
import { SkeletonRows } from "@/components/ui/spinner";
import { auditApi } from "@/lib/api/endpoints/homeowners";
import type { AuditAction, AuditEntry } from "@/lib/api/types";
import { errorMessage } from "@/lib/format";

const actionLabels: Record<AuditAction, string> = {
  "homeowner.created": "Created Homeowner",
  "homeowner.updated": "Updated Homeowner",
  "homeowner.deactivated": "Deactivated account",
  "homeowner.reactivated": "Reactivated account",
  "homeowner.password_link_sent": "Sent set-password link",
  "homeowner.2fa_reset": "Reset two-factor authentication",
  "settings.updated": "Changed platform settings",
  "camera.privacy_on": "Turned privacy mode on",
  "camera.privacy_off": "Turned privacy mode off",
};

const fieldLabels: Record<string, string> = {
  full_name: "Full name",
  email: "Email",
  phone: "Phone",
  retention_days: "Retention period (days)",
  session_idle_timeout_minutes: "Session idle timeout (minutes)",
  alert_cooldown_minutes: "Alert cooldown (minutes)",
};

function describeDetails(entry: AuditEntry): string[] {
  return Object.entries(entry.details).map(([field, value]) => {
    const label = fieldLabels[field] ?? field;
    if (value && typeof value === "object" && "from" in value && "to" in value) {
      const change = value as { from: unknown; to: unknown };
      return `${label}: ${String(change.from)} → ${String(change.to)}`;
    }
    return `${label}: ${String(value)}`;
  });
}

/** UP-02 / UP-06: audit trail, optionally for a single account. */
export function AuditLogTable({ targetId }: { targetId?: string }) {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["audit-log", { targetId, page }],
    queryFn: () => auditApi.list({ target_id: targetId, page }),
    placeholderData: keepPreviousData,
  });

  if (query.isPending) return <SkeletonRows />;
  if (query.isError) return <Alert tone="error">{errorMessage(query.error)}</Alert>;
  if (query.data.items.length === 0) {
    return <p className="py-4 text-sm text-text-muted">No audit entries yet.</p>;
  }
  return (
    <>
      <div className="overflow-x-auto">
        <table className={tableClass}>
          <thead className={theadClass}>
            <tr>
              <th scope="col" className={thClass}>When</th>
              <th scope="col" className={thClass}>Who</th>
              <th scope="col" className={thClass}>Action</th>
              {!targetId && <th scope="col" className={thClass}>Target</th>}
              <th scope="col" className={thClass}>Details</th>
            </tr>
          </thead>
          <tbody className={tbodyClass}>
            {query.data.items.map((entry) => (
              <tr key={entry.id} className="align-top">
                <td className={`${tdClass} whitespace-nowrap text-text-muted`}><RelativeTime iso={entry.at} /></td>
                <td className={tdClass}>{entry.actor_name}</td>
                <td className={tdClass}>{actionLabels[entry.action] ?? entry.action}</td>
                {!targetId && <td className={tdClass}>{entry.target_label}</td>}
                <td className={`${tdClass} text-text-muted`}>
                  <ul className="space-y-0.5">
                    {describeDetails(entry).map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination
        page={query.data.page}
        pageSize={query.data.page_size}
        total={query.data.total}
        onPage={setPage}
      />
    </>
  );
}
