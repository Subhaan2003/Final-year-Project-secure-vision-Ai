"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PasswordField, TextField } from "@/components/ui/field";
import { ApiError } from "@/lib/api/errors";
import { homePathFor, useAuth } from "@/lib/auth/auth-context";
import { safeNextPath } from "@/lib/auth/redirect";
import { accountLockedPath } from "./account-locked";

const schema = z.object({
  email: z.string().trim().min(1, "Enter your email.").pipe(z.email("Enter a valid email address.")),
  password: z.string().min(1, "Enter your password."),
});
type FormValues = z.infer<typeof schema>;

const reasonMessages = {
  idle: "You were signed out because you were inactive. Please sign in again.",
  expired: "Your session has expired. Please sign in again.",
  manual: "You have signed out.",
} as const;

export function loginErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "INVALID_CREDENTIALS") return "Email or password is incorrect.";
    if (error.code === "ACCOUNT_DEACTIVATED") return error.message;
    if (error.code === "NETWORK_ERROR") return error.message;
  }
  return "Sign-in failed. Please try again.";
}

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNextPath(searchParams.get("next"));
  const { status, me, login, signOutReason } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  // Already signed in (or just signed in): leave the login page.
  useEffect(() => {
    if (status === "signedIn" && me) router.replace(next ?? homePathFor(me.user.role));
  }, [status, me, next, router]);

  const onSubmit = handleSubmit(async ({ email, password }) => {
    setFormError(null);
    try {
      const outcome = await login(email, password);
      if (outcome === "totpRequired") {
        router.push(next ? `/login/2fa?next=${encodeURIComponent(next)}` : "/login/2fa");
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === "ACCOUNT_LOCKED") {
        router.push(accountLockedPath(error));
        return;
      }
      setFormError(loginErrorMessage(error));
    }
  });

  return (
    <>
      <h1 className="text-2xl font-semibold text-text">Welcome back</h1>
      <p className="mt-1 text-sm text-text-muted">Sign in to your secure workspace.</p>

      {signOutReason && !formError && (
        <Alert tone="info" className="mt-4">
          {reasonMessages[signOutReason]}
        </Alert>
      )}
      {formError && (
        <Alert tone="error" className="mt-4">
          {formError}
        </Alert>
      )}

      <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
        <TextField
          label="Email"
          type="email"
          autoComplete="username"
          error={errors.email?.message}
          {...register("email")}
        />
        <PasswordField
          label="Password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register("password")}
        />
        <div className="flex justify-end">
          <Link href="/forgot-password" className="text-sm font-medium text-accent hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" fullWidth loading={isSubmitting}>
          Sign in
        </Button>
      </form>
      <p className="mt-6 text-center text-xs text-text-muted">
        Accounts are created by the administrator. There is no public sign-up.
      </p>
    </>
  );
}


// ===== Sprint 1 Activity: S1-8 / KAN-21 =====
// Login form reference (non-executable; activity record only).
//
// const schema = z.object({
//   email: z.string().trim().min(1).pipe(z.email()),
//   password: z.string().min(1),
// });
//
// const onSubmit = handleSubmit(async ({ email, password }) => {
//   try {
//     const outcome = await login(email, password);
//     if (outcome === "totpRequired") {
//       router.push("/login/2fa");
//     }
//   } catch (error) {
//     setFormError(loginErrorMessage(error));
//   }
// });
