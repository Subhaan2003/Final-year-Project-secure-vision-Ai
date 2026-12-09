"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { requestPasswordReset } from "@/lib/api/endpoints/auth";
import { ApiError } from "@/lib/api/errors";
import { config } from "@/lib/config";

const schema = z.object({
  email: z.string().trim().min(1, "Enter your email.").pipe(z.email("Enter a valid email address.")),
});
type FormValues = z.infer<typeof schema>;

export function ForgotPasswordForm() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const onSubmit = handleSubmit(async ({ email }) => {
    setFormError(null);
    try {
      await requestPasswordReset({ email });
      setSentTo(email);
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : "Something went wrong. Please try again.");
    }
  });

  if (sentTo) {
    return (
      <>
        <h1 className="text-xl font-semibold text-text">Check your email</h1>
        <Alert tone="success" className="mt-4">
          If an account exists for <strong>{sentTo}</strong>, we have sent a link to reset the
          password. The link works once and expires in 15 minutes.
        </Alert>
        {config.apiMode === "mock" && (
          <p className="mt-4 text-sm text-text-muted">
            Mock mode: emails are captured in the{" "}
            <Link href="/dev/mailbox" className="font-medium text-accent hover:underline">
              mock mailbox
            </Link>
            .
          </p>
        )}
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
      <h1 className="text-xl font-semibold text-text">Forgot your password?</h1>
      <p className="mt-1 text-sm text-text-muted">
        Enter the email for your account and we will send you a link to reset your password.
      </p>
      {formError && (
        <Alert tone="error" className="mt-4">
          {formError}
        </Alert>
      )}
      <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register("email")}
        />
        <Button type="submit" fullWidth loading={isSubmitting}>
          Send reset link
        </Button>
      </form>
      <Link
        href="/login"
        className="mt-6 inline-block text-sm font-medium text-accent hover:underline"
      >
        Back to sign in
      </Link>
    </>
  );
}
