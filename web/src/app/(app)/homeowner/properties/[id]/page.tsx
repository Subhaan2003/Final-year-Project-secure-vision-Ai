import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { PropertyDetail } from "@/features/properties/properties-screens";

// Needs the browser-only session; see (app)/layout.tsx.
export const instant = false;

export const metadata: Metadata = { title: "Property · Secure Vision AI" };

export default function PropertyPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <PropertyDetail />
    </Suspense>
  );
}
