import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { TwoFactorForm } from "@/features/auth/two-factor-form";

export const metadata: Metadata = { title: "Two-factor authentication · Secure Vision AI" };

export default function TwoFactorPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <TwoFactorForm />
    </Suspense>
  );
}
