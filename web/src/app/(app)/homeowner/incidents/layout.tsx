import { Suspense, type ReactNode } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { IncidentsLayout } from "@/features/preview/incidents";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

/** Incident list beside the selected incident (PID08). */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<LoadingState />}>
      <IncidentsLayout>{children}</IncidentsLayout>
    </Suspense>
  );
}
