import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { Stack, useRouter } from "expo-router";
import { ShieldCheck } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Alert as NativeAlert, Pressable, View } from "react-native";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LoadingScreen } from "@/components/ui/loading";
import { Screen } from "@/components/ui/screen";
import { SwitchRow } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import { getCamera, removeCamera, setCameraAiFeatures, setCameraPrivacy, testCamera } from "@/lib/api/cameras";
import { ApiError } from "@/lib/api/errors";
import type { Camera, CameraAiFeatures } from "@/lib/api/types";
import { formatRelative } from "@/lib/format";
import { AI_FEATURES, NEEDS_PERSON_TRACKING, NEEDS_TRACKING_MESSAGE } from "@/lib/validation/ai";
import { useTheme } from "@/theme/theme";
import { space } from "@/theme/tokens";
import { LastSeen } from "./camera-card";
import { CameraDetailsForm, UpdateConnectionForm } from "./camera-forms";
import { CAMERA_STATUS_POLL_MS, CameraStatusBadge, CameraTestBadge, errorReasonText } from "./camera-parts";

type Notice = { tone: "success" | "error"; text: string } | null;

const errorText = (error: unknown) =>
  error instanceof ApiError ? error.message : "Something went wrong. Please try again.";

/** Light tap on the phone for important actions (DESIGN.md 10.5). Ignored where not supported. */
function tap() {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

/** Puts a changed camera into the cache and refreshes the camera list. */
function useCameraSaved() {
  const queryClient = useQueryClient();
  return async (updated: Camera) => {
    queryClient.setQueryData(["cameras", updated.id], updated);
    await queryClient.invalidateQueries({ queryKey: ["cameras"] });
  };
}

function StatusCard({ camera, now }: { camera: Camera; now: number }) {
  const reason = !camera.privacy_mode && camera.error_reason ? errorReasonText[camera.error_reason] : null;
  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm }}>
        <Text variant="sectionTitle">Status</Text>
        <CameraStatusBadge camera={camera} />
      </View>
      <LastSeen camera={camera} now={now} />
      {reason && (
        <Alert tone="error">
          {reason.title}. {reason.help}
        </Alert>
      )}
    </Card>
  );
}

/** CM-09: privacy mode stops live view and AI processing for this camera. */
function PrivacyCard({ camera }: { camera: Camera }) {
  const saved = useCameraSaved();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(enabled: boolean) {
    setBusy(true);
    setError(null);
    try {
      await saved(await setCameraPrivacy(camera.id, enabled));
      tap();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  function onValueChange(enabled: boolean) {
    if (!enabled) {
      void change(false);
      return;
    }
    // Turning it on stops monitoring, so ask first.
    NativeAlert.alert(
      "Turn on privacy mode?",
      `Live view and AI detection stop for ${camera.name} until you turn privacy mode off.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Turn on", onPress: () => void change(true) },
      ],
    );
  }

  return (
    <Card>
      <Text variant="sectionTitle">Privacy</Text>
      <SwitchRow
        label="Privacy mode"
        description="Stops the live view and AI processing for this camera until you turn it off. Changes are recorded in the audit log."
        value={camera.privacy_mode}
        disabled={busy}
        onValueChange={onValueChange}
      />
      {error && <Alert tone="error">{error}</Alert>}
    </Card>
  );
}

/** CM-05: turn each AI feature on or off for this camera, then save (as on the web). */
function AiCard({ camera }: { camera: Camera }) {
  const { color } = useTheme();
  const saved = useCameraSaved();
  // Unsaved changes; null means "show what is saved".
  const [draft, setDraft] = useState<CameraAiFeatures | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const features = draft ?? camera.ai_features;
  const dirty = JSON.stringify(features) !== JSON.stringify(camera.ai_features);

  function toggle(key: keyof CameraAiFeatures, value: boolean) {
    setNotice(null);
    setDraft((prev) => {
      const next = { ...(prev ?? camera.ai_features), [key]: value };
      // Features that work on tracked people switch off with person tracking.
      if (key === "person_tracking" && !value) {
        for (const k of NEEDS_PERSON_TRACKING) next[k] = false;
      }
      return next;
    });
  }

  async function save() {
    setSaving(true);
    try {
      await saved(await setCameraAiFeatures(camera.id, features));
      setDraft(null);
      setNotice({ tone: "success", text: "AI settings saved for this camera." });
      tap();
    } catch (e) {
      setNotice({ tone: "error", text: errorText(e) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <Text variant="sectionTitle">AI detection</Text>
      <Text variant="small" tone="muted">
        AI assists. People decide. Every detection starts as a potential event for you to review.
      </Text>
      {camera.privacy_mode && (
        <Alert tone="warning">
          Privacy mode is on, so AI processing is stopped for this camera. Your choices below apply again when you
          turn privacy mode off.
        </Alert>
      )}
      <View>
        {AI_FEATURES.map((f) => {
          const blocked = NEEDS_PERSON_TRACKING.includes(f.key) && !features.person_tracking;
          return (
            <SwitchRow
              key={f.key}
              label={f.label}
              description={f.description}
              value={features[f.key]}
              disabled={blocked || saving}
              hint={blocked ? NEEDS_TRACKING_MESSAGE : undefined}
              onValueChange={(v) => toggle(f.key, v)}
            />
          );
        })}
      </View>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      <Button title="Save AI settings" onPress={() => void save()} loading={saving} disabled={!dirty} />
      <View style={{ gap: space.xs }}>
        {["No face recognition", "No identity matching across cameras", "Video is processed in your home"].map((t) => (
          <View key={t} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
            <ShieldCheck size={16} strokeWidth={1.5} color={color.accent} />
            <Text variant="small">{t}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

type Mode = "view" | "edit" | "connection";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: 2 }}>
      <Text variant="small" tone="muted">
        {label}
      </Text>
      {typeof children === "string" ? <Text>{children}</Text> : children}
    </View>
  );
}

/** CM-02 / CM-07: name, location, property and whether connection details are saved. */
function DetailsCard({ camera, onEdit, onConnection }: { camera: Camera; onEdit: () => void; onConnection: () => void }) {
  const router = useRouter();
  const { color } = useTheme();
  return (
    <Card>
      <Text variant="sectionTitle">Details</Text>
      <Row label="Location">
        {camera.location_label ?? (
          <Text tone="muted">Not set</Text>
        )}
      </Row>
      <Row label="Property">
        <Pressable
          accessibilityRole="link"
          onPress={() => router.push({ pathname: "/account/properties/[id]", params: { id: camera.property_id } })}
          hitSlop={8}
        >
          <Text style={{ color: color.accent }}>{camera.property_name}</Text>
        </Pressable>
      </Row>
      <Row label="Connection details">{camera.has_credentials ? "Saved securely (hidden)" : "Missing"}</Row>
      <Button title="Edit camera" variant="secondary" onPress={onEdit} />
      <Button title="Update connection details" variant="secondary" onPress={onConnection} />
    </Card>
  );
}

/** CM-03: ask the on-premises machine to test the camera; the screen polls until it reports. */
function ConnectionTestCard({ camera, now }: { camera: Camera; now: number }) {
  const saved = useCameraSaved();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const test = camera.last_test;
  const pending = test?.status === "pending";

  async function start() {
    setBusy(true);
    setError(null);
    try {
      await saved(await testCamera(camera.id));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm }}>
        <Text variant="sectionTitle">Connection test</Text>
        <CameraTestBadge test={test} />
      </View>
      <Text variant="small" tone="muted">
        The machine at your home tries to open the camera stream and reports back. Video is not sent to the cloud.
      </Text>
      {test && (
        <View accessibilityLiveRegion="polite" style={{ gap: 2 }}>
          <Text>{test.message}</Text>
          <Text variant="small" tone="muted">
            Requested {formatRelative(test.requested_at, now)}
            {test.completed_at ? ` · finished ${formatRelative(test.completed_at, now)}` : ""}
          </Text>
        </View>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <Button
        title={pending ? "Testing…" : test ? "Test again" : "Test connection"}
        onPress={() => void start()}
        loading={busy || pending}
      />
    </Card>
  );
}

/** CM-06: the latest request to change the connection details, as on the web. */
function ConnectionChangeNotice({ change }: { change: NonNullable<Camera["connection_change"]> }) {
  const tone = change.status === "applied" ? "success" : change.status === "rejected" ? "error" : "info";
  const title =
    change.status === "pending"
      ? "Testing new connection details"
      : change.status === "applied"
        ? "Connection details updated"
        : "Connection details not changed";
  return (
    <Alert tone={tone}>
      {title}. {change.message}
    </Alert>
  );
}

/** CM-02: remove the camera and its stored connection details, after asking. */
function RemoveCard({ camera }: { camera: Camera }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await removeCamera(camera.id);
      tap();
      // Forget this camera, then refresh the lists (its own query would 404).
      queryClient.removeQueries({ queryKey: ["cameras", camera.id] });
      await queryClient.invalidateQueries({ queryKey: ["cameras"] });
      router.dismissTo({ pathname: "/cameras", params: { removed: "1" } });
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  function confirm() {
    NativeAlert.alert(`Remove ${camera.name}?`, "This cannot be undone. You can add the camera again later.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => void remove() },
    ]);
  }

  return (
    <Card>
      <Text variant="sectionTitle">Remove camera</Text>
      <Text variant="small" tone="muted">
        The camera is removed from your account and its stored connection details are deleted.
      </Text>
      {error && <Alert tone="error">{error}</Alert>}
      <Button title="Remove camera" variant="danger" onPress={confirm} loading={busy} />
    </Card>
  );
}

/**
 * A camera's details on the phone (CM-02 to CM-10). Connection details are write-only:
 * the phone never receives an RTSP address or credentials, it can only replace them.
 */
export function CameraDetail({ id, added = false }: { id: string; added?: boolean }) {
  const router = useRouter();
  const saved = useCameraSaved();
  const [mode, setMode] = useState<Mode>("view");
  const [notice, setNotice] = useState<Notice>(added ? { tone: "success", text: "Camera added." } : null);
  const camera = useQuery({
    queryKey: ["cameras", id],
    queryFn: () => getCamera(id),
    // Poll fast while the on-premises machine is testing (CM-03, CM-06); otherwise keep the status current.
    refetchInterval: (query) =>
      query.state.data?.last_test?.status === "pending" || query.state.data?.connection_change?.status === "pending"
        ? 1000
        : CAMERA_STATUS_POLL_MS,
  });

  if (camera.isPending) return <LoadingScreen />;
  if (camera.isError) {
    const missing = camera.error instanceof ApiError && camera.error.status === 404;
    return (
      <Screen edges={["left", "right"]}>
        <Stack.Screen options={{ title: "Camera" }} />
        <Alert tone="error">{missing ? "Camera not found." : errorText(camera.error)}</Alert>
        <Button title="Back to cameras" variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }
  const c = camera.data;
  const place = [c.location_label ?? "No location", c.property_name].filter(Boolean).join(" · ");

  if (mode !== "view") {
    return (
      <Screen edges={["left", "right"]}>
        <Stack.Screen options={{ title: c.name }} />
        <Card>
          {mode === "edit" ? (
            <CameraDetailsForm
              camera={c}
              onCancel={() => setMode("view")}
              onSaved={async (updated) => {
                await saved(updated);
                setMode("view");
                setNotice({ tone: "success", text: "Changes saved." });
              }}
            />
          ) : (
            <UpdateConnectionForm
              camera={c}
              onCancel={() => setMode("view")}
              onSubmitted={async (updated) => {
                await saved(updated);
                setNotice(null);
                setMode("view");
              }}
            />
          )}
        </Card>
      </Screen>
    );
  }

  return (
    <Screen edges={["left", "right"]}>
      <Stack.Screen options={{ title: c.name }} />
      <View style={{ gap: 2 }}>
        <Text variant="screenTitle">{c.name}</Text>
        <Text variant="small" tone="muted">
          {place}
        </Text>
      </View>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {c.connection_change && <ConnectionChangeNotice change={c.connection_change} />}
      {!c.privacy_mode && (
        <Button
          title="Open live view"
          onPress={() => router.push({ pathname: "/watch/[id]", params: { id: c.id } })}
        />
      )}
      <StatusCard camera={c} now={camera.dataUpdatedAt} />
      <DetailsCard
        camera={c}
        onEdit={() => {
          setNotice(null);
          setMode("edit");
        }}
        onConnection={() => {
          setNotice(null);
          setMode("connection");
        }}
      />
      <ConnectionTestCard camera={c} now={camera.dataUpdatedAt} />
      <PrivacyCard camera={c} />
      <AiCard camera={c} />
      <RemoveCard camera={c} />
    </Screen>
  );
}
