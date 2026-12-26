import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { ActivityIndicator, View } from "react-native";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { settingsApi } from "@/lib/api/admin";
import type { PlatformSettings } from "@/lib/api/types";
import { apiFieldErrors, errorMessage, formatRelative } from "@/lib/format";
import { SETTINGS_LIMITS, settingsSchema, type SettingKey, type SettingsInput, type SettingsValues } from "@/lib/validation/settings";
import { useTheme } from "@/theme/theme";
import { space } from "@/theme/tokens";

/** The same words as web/src/features/settings/platform-settings.tsx. */
const descriptions: Record<SettingKey, string> = {
  retention_days: "How long incident records and snapshots are kept before deletion.",
  session_idle_timeout_minutes: "Web users are signed out after this much inactivity.",
  alert_cooldown_minutes: "Minimum gap before the same alert is sent again for a camera.",
};

const keys = Object.keys(SETTINGS_LIMITS) as SettingKey[];

function SettingsForm({ settings }: { settings: PlatformSettings }) {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<SettingsInput, unknown, SettingsValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      retention_days: String(settings.retention_days),
      session_idle_timeout_minutes: String(settings.session_idle_timeout_minutes),
      alert_cooldown_minutes: String(settings.alert_cooldown_minutes),
    },
  });

  const submit = handleSubmit(async (values) => {
    setNotice(null);
    try {
      const updated = await settingsApi.update(values);
      queryClient.setQueryData(["settings"], updated);
      await queryClient.invalidateQueries({ queryKey: ["audit-log"] });
      reset({
        retention_days: String(values.retention_days),
        session_idle_timeout_minutes: String(values.session_idle_timeout_minutes),
        alert_cooldown_minutes: String(values.alert_cooldown_minutes),
      });
      setNotice({ tone: "success", text: "Settings saved. The change is recorded in the audit log." });
    } catch (error) {
      const fields = apiFieldErrors(error);
      const known = keys.filter((k) => fields[k]);
      known.forEach((k) => setError(k, { message: fields[k] }));
      if (known.length === 0) setNotice({ tone: "error", text: errorMessage(error) });
    }
  });

  return (
    <View style={{ gap: space.lg }}>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {keys.map((key) => {
        const limits = SETTINGS_LIMITS[key];
        return (
          <Controller
            key={key}
            control={control}
            name={key}
            render={({ field }) => (
              <TextField
                label={`${limits.label} (${limits.unit})`}
                value={String(field.value ?? "")}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                keyboardType="number-pad"
                hint={`${descriptions[key]} Allowed: ${limits.min}–${limits.max} ${limits.unit}. Default: ${limits.default}.`}
                error={errors[key]?.message}
              />
            )}
          />
        );
      })}
      <Button title="Save settings" onPress={() => void submit()} loading={isSubmitting} disabled={!isDirty} />
      <Button
        title="Use defaults"
        variant="secondary"
        disabled={isSubmitting}
        onPress={() =>
          reset(
            {
              retention_days: String(SETTINGS_LIMITS.retention_days.default),
              session_idle_timeout_minutes: String(SETTINGS_LIMITS.session_idle_timeout_minutes.default),
              alert_cooldown_minutes: String(SETTINGS_LIMITS.alert_cooldown_minutes.default),
            },
            { keepDefaultValues: true },
          )
        }
      />
    </View>
  );
}

/** UP-06: platform settings (Administrator only). */
export function PlatformSettingsView() {
  const { color } = useTheme();
  const router = useRouter();
  const settings = useQuery({ queryKey: ["settings"], queryFn: settingsApi.get });
  return (
    <>
      <View style={{ gap: space.xs }}>
        <Text variant="screenTitle">Platform settings</Text>
        <Text tone="muted">These apply to every Homeowner. All changes are written to the audit log.</Text>
      </View>
      <Card>
        {settings.isPending && <ActivityIndicator accessibilityLabel="Loading settings" color={color.text} />}
        {settings.isError && <Alert tone="error">{errorMessage(settings.error)}</Alert>}
        {settings.data && (
          <>
            <Text variant="small" tone="muted">
              Last changed {formatRelative(settings.data.updated_at, settings.dataUpdatedAt)}
              {settings.data.updated_by_name ? ` by ${settings.data.updated_by_name}` : " (defaults)"}. See the audit log
              for history.
            </Text>
            <Button title="Open audit log" variant="secondary" onPress={() => router.navigate("/audit-log")} />
            <SettingsForm settings={settings.data} />
          </>
        )}
      </Card>
    </>
  );
}
