"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { LoadingState } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { camerasApi } from "@/lib/api/endpoints/cameras";
import { ApiError } from "@/lib/api/errors";
import type { CameraAiFeatures } from "@/lib/api/types";
import { errorMessage } from "@/lib/format";
import { AI_FEATURES, NEEDS_PERSON_TRACKING } from "@/lib/validation/ai";

/** CM-05 (PID06, switches only): turn each AI feature on or off for one camera. */
export function AiSettings() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const camera = useQuery({ queryKey: ["cameras", id], queryFn: () => camerasApi.get(id) });
  // Unsaved edits; null means "show what is saved".
  const [draft, setDraft] = useState<CameraAiFeatures | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  if (camera.isPending) return <LoadingState />;
  if (camera.isError) {
    const missing = camera.error instanceof ApiError && camera.error.status === 404;
    return (
      <Alert tone="error" title={missing ? "Camera not found" : errorMessage(camera.error)}>
        <Link href="/homeowner/cameras" className="font-medium underline">
          Back to cameras
        </Link>
      </Alert>
    );
  }
  const c = camera.data;
  const features = draft ?? c.ai_features;
  const dirty = JSON.stringify(features) !== JSON.stringify(c.ai_features);

  function toggle(key: keyof CameraAiFeatures, value: boolean) {
    setNotice(null);
    setDraft((prev) => {
      const next = { ...(prev ?? c.ai_features), [key]: value };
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
      const updated = await camerasApi.setAiFeatures(id, features);
      queryClient.setQueryData(["cameras", id], updated);
      // Turning suspicious activity off also turns the face-obscured indicator off on the server.
      queryClient.removeQueries({ queryKey: ["ai-settings", id] });
      await queryClient.invalidateQueries({ queryKey: ["cameras"] });
      setDraft(null);
      setNotice({ tone: "success", text: "AI settings saved for this camera." });
    } catch (error) {
      setNotice({ tone: "error", text: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Link href={`/homeowner/cameras/${id}`} className="text-sm font-medium text-accent hover:underline">
        ← {c.name}
      </Link>
      <div className="mt-2">
        <PageHeader
          title="AI settings"
          description={`Choose what to detect on ${c.name}. You stay in control.`}
          actions={
            <Button onClick={save} loading={saving} disabled={!dirty}>
              Save settings
            </Button>
          }
        />
      </div>
      <Alert tone="info" title="AI assists. People decide." className="mb-6">
        Every detection starts as a potential event for you to review. Accuracy varies with lighting,
        placement and scene conditions.
      </Alert>
      {c.privacy_mode && (
        <Alert tone="warning" title="Privacy mode is on" className="mb-6">
          AI processing is stopped for this camera. Your choices below apply again when you turn
          privacy mode off.
        </Alert>
      )}
      {notice && (
        <Alert tone={notice.tone} className="mb-6">
          {notice.text}
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <h2 className="text-lg font-semibold">Detection features</h2>
          <div className="mt-2 divide-y divide-border">
            {AI_FEATURES.map((f) => {
              const blocked = NEEDS_PERSON_TRACKING.includes(f.key) && !features.person_tracking;
              return (
                <Switch
                  key={f.key}
                  label={f.label}
                  description={f.description}
                  checked={features[f.key]}
                  disabled={blocked}
                  hint={blocked ? "Turn on person detection and tracking first." : undefined}
                  onChange={(v) => toggle(f.key, v)}
                />
              );
            })}
          </div>
        </Card>
        <Card>
          <h2 className="text-lg font-semibold">Privacy</h2>
          <ul className="mt-4 space-y-3 text-sm">
            {["No face recognition", "No identity matching across cameras", "Video is processed in your home"].map(
              (t) => (
                <li key={t} className="flex items-center gap-2">
                  <ShieldCheck className="size-4 shrink-0 text-accent" aria-hidden="true" />
                  {t}
                </li>
              ),
            )}
          </ul>
        </Card>
      </div>
      <Card className="mt-6">
        <h2 className="font-semibold">Designed for awareness, not certainty</h2>
        <p className="mt-2 text-sm text-text-muted">
          False positives and missed detections can occur. This is not a replacement for certified
          fire alarms or emergency services. Tracking uses temporary IDs within one camera only; it
          does not identify people.
        </p>
      </Card>
    </>
  );
}
