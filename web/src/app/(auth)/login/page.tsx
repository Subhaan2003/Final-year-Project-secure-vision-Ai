import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/spinner";
import { LoginForm } from "@/features/auth/login-form";

export const metadata: Metadata = { title: "Sign in · Secure Vision AI" };

export default function LoginPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <LoginForm />
    </Suspense>
  );
}
