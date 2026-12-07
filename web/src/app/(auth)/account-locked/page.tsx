import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { AccountLocked } from "@/features/auth/account-locked";

export const metadata: Metadata = { title: "Account locked · Secure Vision AI" };

export default function AccountLockedPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AccountLocked />
    </Suspense>
  );
}
