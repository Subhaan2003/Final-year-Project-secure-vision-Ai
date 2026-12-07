"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { PasswordField } from "@/components/ui/field";
import { PasswordRules } from "@/features/auth/password-rules";
import { changePassword } from "@/lib/api/endpoints/auth";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import { newPasswordWithConfirmSchema } from "@/lib/validation/password";

const schema = z
  .object({ current_password: z.string().min(1, "Enter your current password.") })
  .and(newPasswordWithConfirmSchema)
  .refine((v) => v.new_password !== v.current_password, {
    path: ["new_password"],
    message: "Choose a password different from your current one.",
  });
type FormValues = z.infer<typeof schema>;

const empty = { current_password: "", new_password: "", confirm_password: "" };

/** UP-05: change password (current password required). */
export function ChangePasswordForm() {
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: empty });

  const onSubmit = handleSubmit(async ({ current_password, new_password }) => {
    setNotice(null);
    try {
      await changePassword({ current_password, new_password });
      reset(empty);
      setNotice({
        tone: "success",
        text: "Your password has been changed. Other devices have been signed out.",
      });
    } catch (error) {
      const fields = apiFieldErrors(error);
      const known = (["current_password", "new_password"] as const).filter((f) => fields[f]);
      known.forEach((f) => setError(f, { message: fields[f] }));
      if (known.length === 0) setNotice({ tone: "error", text: errorMessage(error) });
    }
  });

  return (
    <>
      <PageHeader title="Password" description="Change the password you use to sign in." />
      <Card className="max-w-xl">
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
          <PasswordField
            label="Current password"
            autoComplete="current-password"
            error={errors.current_password?.message}
            {...register("current_password")}
          />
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
          <Button type="submit" loading={isSubmitting}>
            Change password
          </Button>
        </form>
      </Card>
    </>
  );
}
