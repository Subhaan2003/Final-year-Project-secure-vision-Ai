"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { TextField } from "@/components/ui/field";
import { LoadingState } from "@/components/ui/spinner";
import { updateProfile } from "@/lib/api/endpoints/auth";
import type { User } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import { profileSchema, type ProfileValues } from "@/lib/validation/profile";

/** UP-05: the signed-in user edits their full name and phone. */
export function ProfileForm() {
  const { me } = useAuth();
  if (!me) return <LoadingState />;
  return <ProfileFormFor user={me.user} />;
}

function ProfileFormFor({ user }: { user: User }) {
  const { reloadMe } = useAuth();
  const isHomeowner = user.role === "Homeowner";
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema(isHomeowner)),
    defaultValues: { full_name: user.full_name, phone: user.phone },
  });

  const onSubmit = handleSubmit(async (values) => {
    setNotice(null);
    try {
      const updated = await updateProfile(values);
      reset({ full_name: updated.user.full_name, phone: updated.user.phone });
      await reloadMe();
      setNotice({ tone: "success", text: "Your profile has been updated." });
    } catch (error) {
      const fields = apiFieldErrors(error);
      const known = (["full_name", "phone"] as const).filter((f) => fields[f]);
      known.forEach((f) => setError(f, { message: fields[f] }));
      if (known.length === 0) setNotice({ tone: "error", text: errorMessage(error) });
    }
  });

  return (
    <>
      <PageHeader title="Profile" description="Your name and contact details." />
      <Card className="max-w-xl">
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
          <TextField
            label="Full name"
            autoComplete="name"
            error={errors.full_name?.message}
            {...register("full_name")}
          />
          <TextField
            label="Email"
            type="email"
            value={user.email}
            readOnly
            disabled
            hint="Only an Administrator can change your email address."
          />
          <TextField
            label={isHomeowner ? "Phone" : "Phone (optional)"}
            type="tel"
            autoComplete="tel"
            placeholder="+92 300 1234567"
            error={errors.phone?.message}
            {...register("phone")}
          />
          <TextField label="Role" value={user.role} readOnly disabled />
          <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
            Save profile
          </Button>
        </form>
      </Card>
    </>
  );
}
