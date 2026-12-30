import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { EventDetail } from "@/features/preview/event-detail";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Event · Secure Vision AI" };

export default function EventPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <EventDetail />
    </Suspense>
  );
}
