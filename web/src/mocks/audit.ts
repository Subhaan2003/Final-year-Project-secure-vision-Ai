import type { AuditAction, AuditEntry } from "@/lib/api/types";
import { clock } from "./clock";
import { getDb, newId, type MockUser } from "./db";

/** Appends an audit-log entry (newest first). */
export function addAudit(
  actor: MockUser,
  action: AuditAction,
  target: { type: AuditEntry["target_type"]; id: string | null; label: string },
  details: Record<string, unknown> = {},
): void {
  getDb().audit.unshift({
    id: newId("aud"),
    at: new Date(clock.now()).toISOString(),
    actor_id: actor.id,
    actor_name: actor.full_name,
    action,
    target_type: target.type,
    target_id: target.id,
    target_label: target.label,
    details,
  });
}

/** { field: { from, to } } for fields whose value changed. */
export function diff<T extends object>(before: T, after: Partial<T>): Record<string, unknown> {
  const changes: Record<string, unknown> = {};
  for (const key of Object.keys(after) as (keyof T)[]) {
    if (after[key] !== undefined && after[key] !== before[key]) {
      changes[key as string] = { from: before[key], to: after[key] };
    }
  }
  return changes;
}
