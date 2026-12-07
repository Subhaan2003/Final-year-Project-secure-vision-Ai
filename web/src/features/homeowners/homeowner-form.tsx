"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import {
  homeownerSchema,
  type HomeownerInput,
  type HomeownerValues,
} from "@/lib/validation/homeowner";

/** Full name, email and phone form used to create and edit Homeowners. */
export function HomeownerForm({
  defaultValues,
  submitLabel,
  onSubmit,
  secondaryAction,
}: {
  defaultValues?: HomeownerInput;
  submitLabel: string;
  onSubmit: (values: HomeownerValues) => Promise<void>;
  secondaryAction?: ReactNode;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<HomeownerInput, unknown, HomeownerValues>({
    resolver: zodResolver(homeownerSchema),
    defaultValues: defaultValues ?? { full_name: "", email: "", phone: "" },
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(values);
    } catch (error) {
      const fields = apiFieldErrors(error);
      const known = (["full_name", "email", "phone"] as const).filter((f) => fields[f]);
      known.forEach((f) => setError(f, { message: fields[f] }));
      if (known.length === 0) setFormError(errorMessage(error));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {formError && <Alert tone="error">{formError}</Alert>}
      <TextField
        label="Full name"
        autoComplete="off"
        error={errors.full_name?.message}
        {...register("full_name")}
      />
      <TextField
        label="Email"
        type="email"
        autoComplete="off"
        error={errors.email?.message}
        {...register("email")}
      />
      <TextField
        label="Phone"
        type="tel"
        autoComplete="off"
        placeholder="+92 300 1234567"
        error={errors.phone?.message}
        {...register("phone")}
      />
      <div className="flex gap-2">
        <Button type="submit" loading={isSubmitting}>
          {submitLabel}
        </Button>
        {secondaryAction}
      </div>
    </form>
  );
}
