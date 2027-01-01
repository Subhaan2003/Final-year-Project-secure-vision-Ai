import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { SystemHealthScreen } from "@/features/preview/system-health";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "System health · Secure Vision AI" };

export default function SystemHealthPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <SystemHealthScreen />
    </Suspense>
  );
}
