import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { HomeownerDetail } from "@/features/homeowners/homeowner-detail";

export const metadata: Metadata = { title: "Homeowner · Secure Vision AI" };

export default function HomeownerPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <HomeownerDetail />
    </Suspense>
  );
}
