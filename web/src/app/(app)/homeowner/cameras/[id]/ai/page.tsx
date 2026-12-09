import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { AiSettings } from "@/features/cameras/ai-settings";

export const metadata: Metadata = { title: "AI settings · Secure Vision AI" };

export default function CameraAiSettingsPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AiSettings />
    </Suspense>
  );
}
