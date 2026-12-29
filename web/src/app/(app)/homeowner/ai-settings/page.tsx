import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { AiSettingsScreen } from "@/features/preview/ai-settings";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "AI settings · Secure Vision AI" };

export default function AiSettingsPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AiSettingsScreen />
    </Suspense>
  );
}
