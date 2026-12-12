import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { CamerasList } from "@/features/cameras/cameras-list";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Cameras · Secure Vision AI" };

export default function CamerasPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <CamerasList />
    </Suspense>
  );
}
