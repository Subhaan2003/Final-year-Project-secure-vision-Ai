import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { PropertyDetail } from "@/features/properties/properties-screens";

export const metadata: Metadata = { title: "Property · Secure Vision AI" };

export default function PropertyPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <PropertyDetail />
    </Suspense>
  );
}
