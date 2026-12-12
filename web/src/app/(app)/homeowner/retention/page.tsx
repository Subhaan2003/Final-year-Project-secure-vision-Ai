import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { RetentionScreen } from "@/features/preview/retention";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

// Clickable UI prototype (mock data only).
export const metadata: Metadata = { title: "Evidence retention (preview) · Secure Vision AI" };

export default function EvidenceRetentionPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <RetentionScreen />
    </Suspense>
  );
}
