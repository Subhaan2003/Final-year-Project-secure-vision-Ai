"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import { propertySchema, type PropertyValues } from "@/lib/validation/property";

export function PropertyForm({
  defaultValues,
  submitLabel,
  onSubmit,
  secondaryAction,
}: {
  defaultValues?: PropertyValues;
  submitLabel: string;
  onSubmit: (values: PropertyValues) => Promise<void>;
  secondaryAction?: ReactNode;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PropertyValues>({
    resolver: zodResolver(propertySchema),
    defaultValues: defaultValues ?? { name: "", address: "", city: "" },
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(values);
    } catch (error) {
      const fields = apiFieldErrors(error);
      const known = (["name", "address", "city"] as const).filter((f) => fields[f]);
      known.forEach((f) => setError(f, { message: fields[f] }));
      if (known.length === 0) setFormError(errorMessage(error));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {formError && <Alert tone="error">{formError}</Alert>}
      <TextField
        label="Property name"
        placeholder="Home"
        hint="A short name you will recognise, e.g. “Home” or “Parents' house”."
        error={errors.name?.message}
        {...register("name")}
      />
      <TextField
        label="Address"
        autoComplete="street-address"
        placeholder="House 12, Street 4, DHA Phase 5"
        error={errors.address?.message}
        {...register("address")}
      />
      <TextField
        label="City"
        autoComplete="address-level2"
        placeholder="Lahore"
        error={errors.city?.message}
        {...register("city")}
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
