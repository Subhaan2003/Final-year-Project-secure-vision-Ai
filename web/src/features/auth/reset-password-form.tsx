"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PasswordField } from "@/components/ui/field";
import { LoadingState } from "@/components/ui/spinner";
import { resetPassword, verifyPasswordToken } from "@/lib/api/endpoints/auth";
import { ApiError } from "@/lib/api/errors";
import { newPasswordWithConfirmSchema } from "@/lib/validation/password";
import { PasswordRules } from "./password-rules";

type FormValues = z.infer<typeof newPasswordWithConfirmSchema>;

const linkClass = "mt-6 inline-block text-sm font-medium text-accent hover:underline";

/**
 * Handles both "reset password" (UP-07) and "set your password" links sent
 * to new Homeowners (UP-02). The link's purpose comes from the API.
 */
export function ResetPasswordForm() {
  const token = useSearchParams().get("token") ?? "";
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [linkExpired, setLinkExpired] = useState(false);

  const info = useQuery({
    queryKey: ["password-token", token],
    queryFn: () => verifyPasswordToken(token),
    enabled: token !== "",
    staleTime: Infinity,
  });

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(newPasswordWithConfirmSchema) });

  const isSet = info.data?.purpose === "set";
  const title = isSet ? "Set your password" : "Reset your password";

  const onSubmit = handleSubmit(async ({ new_password }) => {
    setFormError(null);
    try {
      await resetPassword({ token, new_password });
      setDone(true);
    } catch (error) {
      if (error instanceof ApiError && (error.code === "TOKEN_EXPIRED" || error.code === "TOKEN_INVALID")) {
        setLinkExpired(true);
      } else if (error instanceof ApiError && error.code === "VALIDATION_ERROR") {
        const fields = error.details?.fields as Record<string, string> | undefined;
        setFormError(fields?.new_password ?? error.message);
      } else {
        setFormError(error instanceof ApiError ? error.message : "Something went wrong. Please try again.");
      }
    }
  });

  if (!token || info.isError || linkExpired) {
    const expired =
      linkExpired || (info.error instanceof ApiError && info.error.code === "TOKEN_EXPIRED");
    return (
      <>
        <h1 className="text-xl font-semibold text-text">Link not valid</h1>
        <Alert tone="error" className="mt-4">
          {expired
            ? "This link has expired or has already been used. Links work once and expire after 15 minutes."
            : "This link is not valid. Check that you opened the full link from the email."}
        </Alert>
        <Link href="/forgot-password" className={linkClass}>
          Request a new link
        </Link>
      </>
    );
  }

  if (info.isPending) return <LoadingState label="Checking your link…" />;

  if (done) {
    return (
      <>
        <h1 className="text-xl font-semibold text-text">
          {isSet ? "Your password is set" : "Your password has been reset"}
        </h1>
        <Alert tone="success" className="mt-4">
          You can now sign in with your new password.
          {!isSet && " For your security, you have been signed out on all devices."}
        </Alert>
        <Link href="/login" className={linkClass}>
          Go to sign in
        </Link>
      </>
    );
  }

  return (
    <>
      <h1 className="text-xl font-semibold text-text">{title}</h1>
      <p className="mt-1 text-sm text-text-muted">
        Choose a new password for <strong>{info.data.email}</strong>.
      </p>
      {formError && (
        <Alert tone="error" className="mt-4">
          {formError}
        </Alert>
      )}
      <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
        <PasswordField
          label="New password"
          autoComplete="new-password"
          error={errors.new_password?.message}
          {...register("new_password")}
        />
        <PasswordRules />
        <PasswordField
          label="Confirm new password"
          autoComplete="new-password"
          error={errors.confirm_password?.message}
          {...register("confirm_password")}
        />
        <Button type="submit" fullWidth loading={isSubmitting}>
          {isSet ? "Set password" : "Reset password"}
        </Button>
      </form>
    </>
  );
}
