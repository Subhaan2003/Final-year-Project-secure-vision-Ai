import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { NewCamera } from "@/features/cameras/new-camera";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Add camera · Secure Vision AI" };

export default function NewCameraPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <NewCamera />
    </Suspense>
  );
}
