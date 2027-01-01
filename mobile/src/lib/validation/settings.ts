import { z } from "zod";

/** Platform settings ranges (UP-06), the same as web/src/lib/validation/settings.ts. */
export const SETTINGS_LIMITS = {
  retention_days: { min: 7, max: 90, default: 30, unit: "days", label: "Retention period" },
  session_idle_timeout_minutes: {
    min: 15,
    max: 120,
    default: 30,
    unit: "minutes",
    label: "Session idle timeout",
  },
  alert_cooldown_minutes: { min: 1, max: 30, default: 5, unit: "minutes", label: "Alert cooldown" },
} as const;

export type SettingKey = keyof typeof SETTINGS_LIMITS;

function rangeSchema(key: SettingKey) {
  const { min, max, unit } = SETTINGS_LIMITS[key];
  const message = `Enter a whole number from ${min} to ${max} ${unit}.`;
  return z.coerce.number({ error: message }).int(message).min(min, message).max(max, message);
}

export const settingsSchema = z.object({
  retention_days: rangeSchema("retention_days"),
  session_idle_timeout_minutes: rangeSchema("session_idle_timeout_minutes"),
  alert_cooldown_minutes: rangeSchema("alert_cooldown_minutes"),
});

export type SettingsInput = z.input<typeof settingsSchema>;
export type SettingsValues = z.output<typeof settingsSchema>;
