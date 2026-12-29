"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Cpu } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { SelectField } from "@/components/ui/field";
import { textLink } from "@/components/ui/link-styles";
import { RelativeTime } from "@/components/ui/relative-time";
import { Skeleton, SkeletonRows } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { aiSettingsApi } from "@/lib/api/endpoints/zones";
import type { CameraAiSettings, Sensitivity } from "@/lib/api/preview-types";
import type { Camera, CameraAiFeatures } from "@/lib/api/types";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import { PipelineBadge } from "./common";
import { camerasQuery } from "./queries";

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
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <fieldset disabled={personOff}>
        <legend className="text-sm font-medium text-text">Person detection sensitivity</legend>
        {personOff && <p className="mt-1 text-xs text-text-muted">Turn on person detection to change this.</p>}
        <div className="mt-2 grid gap-2">
          {SENSITIVITY.map((s) => (
            <label
              key={s.value}
              className={`flex cursor-pointer items-start gap-3 rounded-[var(--radius-button)] border px-3 py-2.5 ${
                sensitivity === s.value ? "border-primary bg-surface-raised" : "border-border-input"
              }`}
            >
              <input
                type="radio"
                name="sensitivity"
                value={s.value}
                checked={sensitivity === s.value}
                onChange={() => setSensitivity(s.value)}
                className="mt-0.5 size-4 accent-[var(--color-primary)]"
              />
              <span>
                <span className="block text-sm font-medium text-text">{s.label}</span>
                <span className="block text-xs text-text-muted">{s.text}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-4 border-t border-border">
        <Switch
          label="Face-obscured indicator"
          description="Flags a person whose face is covered, for your review only. Off by default. It never identifies anyone."
          checked={faceObscured}
          disabled={suspiciousOff && !faceObscured}
          onChange={setFaceObscured}
          hint={suspiciousOff ? "Needs suspicious activity to be on for this camera." : undefined}
        />
        {errors.face_obscured && <p className="text-xs text-danger">{errors.face_obscured}</p>}
      </div>

      {save.isError && !Object.keys(errors).length && (
        <Alert tone="error" className="mt-4">
          {errorMessage(save.error)}
        </Alert>
      )}
      {save.isSuccess && !changed && (
        <Alert tone="success" className="mt-4">
          Saved. The on-premises machine gets the new settings the next time it asks for them.
        </Alert>
      )}
      <Button type="submit" className="mt-4" loading={save.isPending} disabled={!changed}>
        Save settings
      </Button>
    </form>
  );
}

/** PD-04, PD-06, SA-08 (PID06): sensitivity, pipeline status and the face-obscured switch. */
export function AiSettingsScreen() {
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
    <>
      <PageHeader title="AI settings" description="Choose how each camera detects. You stay in control." />
      <Alert tone="info" title="AI assists. People decide." className="mb-6">
        Every detection starts as potential and waits for your review. Accuracy depends on lighting, placement and the scene.
      </Alert>
      {cameras.isPending && <Skeleton className="h-64 w-full rounded-[var(--radius-card)]" />}
      {cameras.isError && <Alert tone="error">{errorMessage(cameras.error)}</Alert>}
      {cameras.data?.length === 0 && (
        <Card className="text-center text-sm text-text-muted">Add a camera first to set up its AI.</Card>
      )}
      {camera && (
        <>
          <SelectField label="Camera" className="mb-6 w-64" value={camera.id} onChange={(e) => setCameraId(e.target.value)}>
            {cameras.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="space-y-6">
              <Card>
                <h2 className="flex items-center gap-2 text-[15px] font-medium">
                  <Cpu className="size-[18px] text-text-muted" aria-hidden="true" />
                  AI pipeline status
                </h2>
                {settings.isPending && <SkeletonRows rows={1} />}
                {settings.data && (
                  <div className="mt-3 space-y-2">
                    <PipelineBadge status={settings.data.pipeline.status} />
                    <p className="text-sm text-text">{settings.data.pipeline.message}</p>
                    {settings.data.pipeline.since && (
                      <p className="text-xs text-text-muted">
                        Since <RelativeTime iso={settings.data.pipeline.since} /> · reported by the on-premises machine
                      </p>
                    )}
                  </div>
                )}
              </Card>
              <Card>
                <h2 className="text-[15px] font-medium">Detection features</h2>
                <ul className="mt-2 divide-y divide-border">
                  {FEATURES.map((f) => (
                    <li key={f.key} className="flex items-start justify-between gap-4 py-3">
                      <span>
                        <span className="block text-sm font-medium text-text">{f.label}</span>
                        <span className="block text-xs text-text-muted">{f.text}</span>
                      </span>
                      <span className="text-sm text-text-muted">{camera.ai_features[f.key] ? "On" : "Off"}</span>
                    </li>
                  ))}
                </ul>
                <Link href={`/homeowner/cameras/${camera.id}/ai`} className={`${textLink} text-sm`}>
                  Turn features on or off on the camera page
                </Link>
              </Card>
            </div>
            <Card>
              <h2 className="mb-4 text-[15px] font-medium">Detection settings</h2>
              {settings.isError && <Alert tone="error">{errorMessage(settings.error)}</Alert>}
              {settings.data && (
                <SettingsForm key={camera.id} camera={camera} settings={settings.data} />
              )}
              <p className="mt-6 text-xs font-medium text-text">No face recognition. No biometric identification.</p>
            </Card>
          </div>
          <p className="mt-6 text-xs text-text-muted">
            Designed for awareness, not certainty. Detections can be wrong or missed. This is not a certified fire alarm.
          </p>
        </>
      )}
    </>
  );
}
