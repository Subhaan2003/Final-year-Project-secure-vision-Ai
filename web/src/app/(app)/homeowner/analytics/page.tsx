import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { AnalyticsScreen } from "@/features/preview/analytics";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Analytics · Secure Vision AI" };

export default function AnalyticsPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AnalyticsScreen />
    </Suspense>
  );
}
