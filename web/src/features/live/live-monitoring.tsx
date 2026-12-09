"use client";

import { useState } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { updatePreferences } from "@/lib/api/endpoints/auth";
import { useAuth } from "@/lib/auth/auth-context";
import { LiveGrid, type GridLayout } from "./live-grid";

/** Live monitoring page. The chosen layout is saved on the account (LM-06). */
export function LiveMonitoring() {
  const { me, reloadMe } = useAuth();
  const [chosen, setChosen] = useState<GridLayout | null>(null);
  if (!me) return <LoadingState />;
  const layout = chosen ?? me.preferences.live_layout;

  async function change(next: GridLayout) {
    setChosen(next); // show it at once
    try {
      await updatePreferences({ live_layout: next });
      await reloadMe();
    } catch {
      // Not saved; the layout still applies for this visit.
    }
  }

  return <LiveGrid layout={layout} onLayoutChange={change} />;
}
