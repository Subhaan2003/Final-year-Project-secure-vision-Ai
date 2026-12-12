"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { loginWithTotp } from "@/lib/api/endpoints/auth";
import { ApiError } from "@/lib/api/errors";
import { homePathFor, useAuth } from "@/lib/auth/auth-context";
import { safeNextPath } from "@/lib/auth/redirect";
import { accountLockedPath } from "./account-locked";

export const totpCodeSchema = z
  .string()
  .transform((v) => v.replace(/\s/g, ""))
  .pipe(z.string().regex(/^\d{6}$/, "Enter the 6-digit code from your authenticator app."));

const schema = z.object({ code: totpCodeSchema });
type FormInput = z.input<typeof schema>;
type FormValues = z.output<typeof schema>;

export function TwoFactorForm() {
  const router = useRouter();
  const next = safeNextPath(useSearchParams().get("next"));
  const { status, me, pendingMfaToken, acceptTokens, clearPendingMfa } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);

  const {
    register,
    handleSubmit,
    setFocus,
    resetField,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormValues>({ resolver: zodResolver(schema) });

  useEffect(() => {
    if (status === "signedIn" && me) router.replace(next ?? homePathFor(me.user.role));
  }, [status, me, next, router]);

  const onSubmit = handleSubmit(async ({ code }) => {
    if (!pendingMfaToken) return;
    setFormError(null);
    try {
      const tokens = await loginWithTotp({ mfa_token: pendingMfaToken, code });
      await acceptTokens(tokens);
    } catch (error) {
      if (error instanceof ApiError && error.code === "ACCOUNT_LOCKED") {
        clearPendingMfa();
        router.push(accountLockedPath(error));
      } else if (error instanceof ApiError && error.code === "MFA_EXPIRED") {
        clearPendingMfa();
        setExpired(true);
      } else if (error instanceof ApiError && error.code === "INVALID_TOTP_CODE") {
        setFormError("That code is not correct. Check your authenticator app and try again.");
        resetField("code");
        setFocus("code");
      } else {
        setFormError(error instanceof ApiError ? error.message : "Verification failed. Please try again.");
      }
    }
  });

  if (!pendingMfaToken || expired) {
    return (
      <>
        <h1 className="text-xl font-semibold text-text">Two-factor authentication</h1>
        <Alert tone="warning" className="mt-4">
          {expired
            ? "Your sign-in attempt has expired. Please sign in again."
            : "Start by signing in with your email and password."}
        </Alert>
        <Link
          href="/login"
          className="mt-6 inline-block text-sm font-medium text-accent hover:underline"
        >
          Back to sign in
        </Link>
      </>
    );
  }

  return (
    <>
      <h1 className="text-xl font-semibold text-text">Two-factor authentication</h1>
      <p className="mt-1 text-sm text-text-muted">
        Open your authenticator app and enter the 6-digit code for Secure Vision AI.
      </p>
      {formError && (
        <Alert tone="error" className="mt-4">
          {formError}
        </Alert>
      )}
      <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
        <TextField
          label="Authentication code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          autoFocus
          placeholder="123456"
          className="[&_input]:text-center [&_input]:font-mono [&_input]:text-lg [&_input]:tracking-[0.4em]"
          error={errors.code?.message}
          {...register("code")}
        />
        <Button type="submit" fullWidth loading={isSubmitting}>
          Verify
        </Button>
      </form>
      <Link
        href="/login"
        onClick={() => clearPendingMfa()}
        className="mt-6 inline-block text-sm font-medium text-accent hover:underline"
      >
        Use a different account
      </Link>
    </>
  );
}
