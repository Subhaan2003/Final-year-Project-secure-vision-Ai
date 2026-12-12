import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { CameraDetail } from "@/features/cameras/camera-detail";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Camera · Secure Vision AI" };

export default function CameraPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <CameraDetail />
    </Suspense>
  );
}
