import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Cpu } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Screen } from "@/components/ui/screen";
import { SwitchRow } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import { aiSettingsApi } from "@/lib/api/zones";
import type { CameraAiSettings, Sensitivity } from "@/lib/api/preview-types";
import type { Camera, CameraAiFeatures } from "@/lib/api/types";
import { apiFieldErrors, errorMessage, formatRelative } from "@/lib/format";
import { useTheme } from "@/theme/theme";
import { radius, space } from "@/theme/tokens";
import { camerasQuery, PillField, PipelineBadge, PreviewIntro } from "./common";

const FEATURES: { key: keyof CameraAiFeatures; label: string; text: string }[] = [
  { key: "person_tracking", label: "Person detection and tracking", text: "Temporary track IDs only. No identity matching." },
  { key: "unauthorized_entry", label: "Potential unauthorized entry", text: "Uses your restricted zones and boundary lines." },
  { key: "suspicious_activity", label: "Suspicious activity", text: "Loitering over 60 seconds and the face-obscured indicator." },
  { key: "fire_smoke", label: "Fire and smoke", text: "Works on its own, without person tracking." },
];

const SENSITIVITY: { value: Sensitivity; label: string; text: string }[] = [
  { value: "low", label: "Low", text: "Fewer alerts. Only clear detections." },
  { value: "medium", label: "Medium", text: "Balanced. Recommended for most homes." },
  { value: "high", label: "High", text: "More alerts, including uncertain ones." },
];

function SensitivityChoice({
  value,
  disabled,
  onChange,
}: {
  value: Sensitivity;
  disabled: boolean;
  onChange: (value: Sensitivity) => void;
}) {
  const { color } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Person detection sensitivity" style={{ gap: space.sm }}>
      {SENSITIVITY.map((s) => {
        const on = value === s.value;
        return (
          <Pressable
            key={s.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on, disabled }}
            accessibilityLabel={`${s.label}. ${s.text}`}
            disabled={disabled}
            onPress={() => onChange(s.value)}
            style={({ pressed }) => ({
              flexDirection: "row",
              gap: space.md,
              alignItems: "flex-start",
              borderWidth: 1,
              borderRadius: radius.control,
              borderColor: on ? color.primary : color.borderInput,
              backgroundColor: on ? color.surfaceRaised : color.surface,
              paddingHorizontal: space.md,
              paddingVertical: 10,
              opacity: disabled ? 0.55 : pressed ? 0.8 : 1,
            })}
          >
            <View
              style={{
                marginTop: 3,
                width: 16,
                height: 16,
                borderRadius: 8,
                borderWidth: on ? 5 : 1,
                borderColor: on ? color.primary : color.borderInput,
              }}
            />
            <View style={{ flex: 1 }}>
              <Text variant="label">{s.label}</Text>
              <Text variant="small" tone="muted">
                {s.text}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function SettingsForm({ camera, settings }: { camera: Camera; settings: CameraAiSettings }) {
  const queryClient = useQueryClient();
  const [sensitivity, setSensitivity] = useState(settings.sensitivity);
  const [faceObscured, setFaceObscured] = useState(settings.face_obscured);
  const save = useMutation({
    mutationFn: () => aiSettingsApi.update(camera.id, { sensitivity, face_obscured: faceObscured }),
    onSuccess: (s) => queryClient.setQueryData(["ai-settings", camera.id], s),
  });
  const errors = apiFieldErrors(save.error);
  const suspiciousOff = !camera.ai_features.suspicious_activity;
  const personOff = !camera.ai_features.person_tracking;
  const changed = sensitivity !== settings.sensitivity || faceObscured !== settings.face_obscured;

  return (
    <View style={{ gap: space.md }}>
      <View style={{ gap: space.xs }}>
        <Text variant="label">Person detection sensitivity</Text>
        {personOff && (
          <Text variant="small" tone="muted">
            Turn on person detection to change this.
          </Text>
        )}
      </View>
      <SensitivityChoice value={sensitivity} disabled={personOff} onChange={setSensitivity} />
      <SwitchRow
        label="Face-obscured indicator"
        description="Flags a person whose face is covered, for your review only. Off by default. It never identifies anyone."
        value={faceObscured}
        disabled={suspiciousOff && !faceObscured}
        onValueChange={setFaceObscured}
        hint={suspiciousOff ? "Needs suspicious activity to be on for this camera." : undefined}
      />
      {errors.face_obscured ? (
        <Text variant="small" tone="danger">
          {errors.face_obscured}
        </Text>
      ) : null}
      {save.isError && !Object.keys(errors).length && <Alert tone="error">{errorMessage(save.error)}</Alert>}
      {save.isSuccess && !changed && (
        <Alert tone="success">Saved. The on-premises machine uses the new settings within a minute.</Alert>
      )}
      <Button title="Save settings" loading={save.isPending} disabled={!changed} onPress={() => save.mutate()} />
    </View>
  );
}

/** PD-04, PD-06, SA-08 (PID06): sensitivity, pipeline status and the face-obscured switch. */
export function AiSettingsScreen() {
  const router = useRouter();
  const { color } = useTheme();
  const cameras = useQuery(camerasQuery);
  const [cameraId, setCameraId] = useState("");
  const camera = cameras.data?.find((c) => c.id === cameraId) ?? cameras.data?.[0];
  const settings = useQuery({
    queryKey: ["ai-settings", camera?.id],
    queryFn: () => aiSettingsApi.get(camera!.id),
    enabled: Boolean(camera),
    refetchInterval: 10_000,
  });

  return (
    <Screen edges={["left", "right"]}>
      <PreviewIntro description="Choose how each camera detects. You stay in control." />
      <Alert tone="info">
        <Text variant="label">AI assists. People decide. </Text>
        Every detection starts as potential and waits for your review. Accuracy depends on lighting, placement and the scene.
      </Alert>
      {cameras.isPending && <ActivityIndicator accessibilityLabel="Loading" color={color.textMuted} />}
      {cameras.isError && <Alert tone="error">{errorMessage(cameras.error)}</Alert>}
      {cameras.data?.length === 0 && (
        <Card>
          <Text tone="muted" style={{ textAlign: "center" }}>
            Add a camera first to set up its AI.
          </Text>
        </Card>
      )}
      {camera && (
        <>
          <PillField
            label="Camera"
            value={camera.id}
            onChange={setCameraId}
            options={(cameras.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
          />
          <Card>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
              <Cpu size={18} strokeWidth={1.5} color={color.textMuted} />
              <Text variant="sectionTitle">AI pipeline status</Text>
            </View>
            {settings.isPending && <ActivityIndicator accessibilityLabel="Loading" color={color.textMuted} />}
            {settings.data && (
              <View style={{ gap: space.sm }}>
                <PipelineBadge status={settings.data.pipeline.status} />
                <Text>{settings.data.pipeline.message}</Text>
                {settings.data.pipeline.since && (
                  <Text variant="small" tone="muted">
                    Since {formatRelative(settings.data.pipeline.since)} · reported by the on-premises machine
                  </Text>
                )}
              </View>
            )}
          </Card>
          <Card>
            <Text variant="sectionTitle">Detection features</Text>
            {FEATURES.map((f) => (
              <View key={f.key} style={{ flexDirection: "row", gap: space.lg, alignItems: "flex-start" }}>
                <View style={{ flex: 1 }}>
                  <Text variant="label">{f.label}</Text>
                  <Text variant="small" tone="muted">
                    {f.text}
                  </Text>
                </View>
                <Text variant="small" tone="muted">
                  {camera.ai_features[f.key] ? "On" : "Off"}
                </Text>
              </View>
            ))}
            <Button
              title="Turn features on or off on the camera page"
              variant="secondary"
              onPress={() => router.push(`/cameras/${camera.id}`)}
            />
          </Card>
          <Card>
            <Text variant="sectionTitle">Detection settings</Text>
            {settings.isError && <Alert tone="error">{errorMessage(settings.error)}</Alert>}
            {settings.data && <SettingsForm key={camera.id} camera={camera} settings={settings.data} />}
            <Text variant="label" style={{ fontSize: 12 }}>
              No face recognition. No biometric identification.
            </Text>
          </Card>
          <Text variant="small" tone="muted">
            Designed for awareness, not certainty. Detections can be wrong or missed. This is not a certified fire alarm.
          </Text>
        </>
      )}
    </Screen>
  );
}
