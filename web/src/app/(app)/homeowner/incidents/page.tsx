import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { NoIncidentSelected } from "@/features/preview/incidents";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

// Clickable UI prototype (mock data only).
export const metadata: Metadata = { title: "Incidents (preview) · Secure Vision AI" };

export default function IncidentsPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <NoIncidentSelected />
    </Suspense>
  );
}
