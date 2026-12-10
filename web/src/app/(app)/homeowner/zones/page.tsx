import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { ZonesScreen } from "@/features/preview/zones";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

// Clickable UI prototype (mock data only).
export const metadata: Metadata = { title: "Zones (preview) · Secure Vision AI" };

export default function ZonesPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <ZonesScreen />
    </Suspense>
  );
}
