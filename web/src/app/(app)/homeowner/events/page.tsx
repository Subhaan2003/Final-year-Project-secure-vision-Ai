import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { EventsList } from "@/features/preview/events";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Events · Secure Vision AI" };

export default function EventsPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <EventsList />
    </Suspense>
  );
}
