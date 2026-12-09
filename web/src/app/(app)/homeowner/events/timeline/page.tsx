import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { DailyTimeline } from "@/features/preview/timeline";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

// Clickable UI prototype (mock data only).
export const metadata: Metadata = { title: "Daily timeline (preview) · Secure Vision AI" };

export default function DailyTimelinePage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <DailyTimeline />
    </Suspense>
  );
}
