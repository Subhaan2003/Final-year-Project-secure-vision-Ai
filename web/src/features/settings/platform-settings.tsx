"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { TextField } from "@/components/ui/field";
import { LoadingState } from "@/components/ui/spinner";
import { settingsApi } from "@/lib/api/endpoints/settings";
import type { PlatformSettings } from "@/lib/api/types";
import { RelativeTime } from "@/components/ui/relative-time";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import {
  SETTINGS_LIMITS,
  settingsSchema,
  type SettingKey,
  type SettingsInput,
  type SettingsValues,
} from "@/lib/validation/settings";

const descriptions: Record<SettingKey, string> = {
  retention_days: "How long snapshots and clips are kept before deletion. Events and incidents stay.",
  session_idle_timeout_minutes: "Web users are signed out after this much inactivity.",
  alert_cooldown_minutes: "Minimum gap before the same alert is sent again for a camera.",
};

const keys = Object.keys(SETTINGS_LIMITS) as SettingKey[];

function SettingsForm({ settings }: { settings: PlatformSettings }) {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<SettingsInput, unknown, SettingsValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      retention_days: settings.retention_days,
      session_idle_timeout_minutes: settings.session_idle_timeout_minutes,
      alert_cooldown_minutes: settings.alert_cooldown_minutes,
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setNotice(null);
    try {
      const updated = await settingsApi.update(values);
      queryClient.setQueryData(["settings"], updated);
      await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
      reset(values);
      setNotice({ tone: "success", text: "Settings saved. The change is recorded in the audit log." });
    } catch (error) {
      const fields = apiFieldErrors(error);
      const known = keys.filter((k) => fields[k]);
      known.forEach((k) => setError(k, { message: fields[k] }));
      if (known.length === 0) setNotice({ tone: "error", text: errorMessage(error) });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {keys.map((key) => {
        const limits = SETTINGS_LIMITS[key];
        return (
          <TextField
            key={key}
            label={`${limits.label} (${limits.unit})`}
            type="number"
            inputMode="numeric"
            min={limits.min}
            max={limits.max}
            step={1}
            className="max-w-xs"
            hint={`${descriptions[key]} Allowed: ${limits.min}–${limits.max} ${limits.unit}. Default: ${limits.default}.`}
            error={errors[key]?.message}
            {...register(key)}
          />
        );
      })}
      <div className="flex gap-2">
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          Save settings
        </Button>
        <Button
          variant="secondary"
          disabled={isSubmitting}
          onClick={() =>
            reset(
              {
                retention_days: SETTINGS_LIMITS.retention_days.default,
                session_idle_timeout_minutes: SETTINGS_LIMITS.session_idle_timeout_minutes.default,
                alert_cooldown_minutes: SETTINGS_LIMITS.alert_cooldown_minutes.default,
              },
              { keepDefaultValues: true },
            )
          }
        >
          Use defaults
        </Button>
      </div>
    </form>
  );
}

/** UP-06: platform settings (Administrator only). */
export function PlatformSettingsPage() {
  const settings = useQuery({ queryKey: ["settings"], queryFn: settingsApi.get });
  return (
    <>
      <PageHeader
        title="Platform settings"
        description="These apply to every Homeowner. All changes are written to the audit log."
      />
      <Card className="max-w-2xl">
        {settings.isPending && <LoadingState />}
        {settings.isError && <Alert tone="error">{errorMessage(settings.error)}</Alert>}
        {settings.data && (
          <>
            <p className="mb-6 text-sm text-text-muted">
              Last changed <RelativeTime iso={settings.data.updated_at} />
              {settings.data.updated_by_name ? ` by ${settings.data.updated_by_name}` : " (defaults)"}
              . See the{" "}
              <Link href="/admin/audit-log" className="font-medium text-accent hover:underline">
                audit log
              </Link>{" "}
              for history.
            </p>
            <SettingsForm settings={settings.data} />
          </>
        )}
      </Card>
    </>
  );
}
