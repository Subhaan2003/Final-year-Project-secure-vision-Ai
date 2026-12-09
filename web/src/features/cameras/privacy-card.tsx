"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { camerasApi } from "@/lib/api/endpoints/cameras";
import type { Camera } from "@/lib/api/types";
import { errorMessage } from "@/lib/format";

/** CM-09: privacy mode stops live view and AI processing for this camera. */
export function PrivacyCard({ camera }: { camera: Camera }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(enabled: boolean) {
    setBusy(true);
    setError(null);
    try {
      const updated = await camerasApi.setPrivacy(camera.id, enabled);
      queryClient.setQueryData(["cameras", camera.id], updated);
      await queryClient.invalidateQueries({ queryKey: ["cameras"] });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">Privacy</h2>
      <Switch
        label="Privacy mode"
        description="Stops the live view and AI processing for this camera until you turn it off. Changes are recorded in the audit log."
        checked={camera.privacy_mode}
        disabled={busy}
        onChange={change}
      />
      {error && <Alert tone="error">{error}</Alert>}
    </Card>
  );
}
