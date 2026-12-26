import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { Alert } from "@/components/ui/alert";
import { Pagination } from "@/components/ui/pagination";
import { Text } from "@/components/ui/text";
import { auditApi } from "@/lib/api/admin";
import type { AuditAction, AuditEntry } from "@/lib/api/types";
import { errorMessage, formatRelative } from "@/lib/format";
import { useTheme } from "@/theme/theme";
import { space } from "@/theme/tokens";

/** The same words as web/src/features/audit/audit-log-table.tsx. */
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

export function describeDetails(entry: AuditEntry): string[] {
  return Object.entries(entry.details).map(([field, value]) => {
    const label = fieldLabels[field] ?? field;
    if (value && typeof value === "object" && "from" in value && "to" in value) {
      const change = value as { from: unknown; to: unknown };
      return `${label}: ${String(change.from)} → ${String(change.to)}`;
    }
    return `${label}: ${String(value)}`;
  });
}

function Entry({ entry, showTarget, now }: { entry: AuditEntry; showTarget: boolean; now: number }) {
  const { color } = useTheme();
  return (
    <View
      testID={`audit-${entry.id}`}
      style={{ gap: 2, paddingVertical: space.md, borderTopWidth: 1, borderTopColor: color.border }}
    >
      <Text variant="label">{actionLabels[entry.action] ?? entry.action}</Text>
      {showTarget && <Text>{entry.target_label}</Text>}
      <Text variant="small" tone="muted">
        {entry.actor_name} · {formatRelative(entry.at, now)}
      </Text>
      {describeDetails(entry).map((line) => (
        <Text key={line} variant="small" tone="muted">
          {line}
        </Text>
      ))}
    </View>
  );
}

/** UP-02 / UP-06: audit trail, optionally for a single account. */
export function AuditLogList({ targetId }: { targetId?: string }) {
  const { color } = useTheme();
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["audit-log", { targetId, page }],
    queryFn: () => auditApi.list({ target_id: targetId, page }),
    placeholderData: keepPreviousData,
  });

  if (query.isPending) return <ActivityIndicator accessibilityLabel="Loading audit log" color={color.text} />;
  if (query.isError) return <Alert tone="error">{errorMessage(query.error)}</Alert>;
  if (query.data.items.length === 0) return <Text tone="muted">No audit entries yet.</Text>;
  return (
    <View style={{ gap: space.md }}>
      <View>
        {query.data.items.map((entry) => (
          <Entry key={entry.id} entry={entry} showTarget={!targetId} now={query.dataUpdatedAt} />
        ))}
      </View>
      <Pagination page={query.data.page} pageSize={query.data.page_size} total={query.data.total} onPage={setPage} />
    </View>
  );
}
