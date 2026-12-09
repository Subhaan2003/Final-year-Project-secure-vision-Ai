import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { LiveView } from "@/features/live/live-view";

export const metadata: Metadata = { title: "Live view · Secure Vision AI" };

export default function LiveCameraPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <LiveView />
    </Suspense>
  );
}
