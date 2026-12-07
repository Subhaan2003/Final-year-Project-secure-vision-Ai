"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { SelectField, TextField } from "@/components/ui/field";
import { LoadingState } from "@/components/ui/spinner";
import { secondaryLink } from "@/components/ui/link-styles";
import { propertiesQuery } from "@/features/properties/queries";
import { camerasApi } from "@/lib/api/endpoints/cameras";
import { ApiError } from "@/lib/api/errors";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import { newCameraSchema, type NewCameraValues } from "@/lib/validation/camera";
import { CredentialFields, credentialsNotice, LocationField } from "./camera-parts";

const fields = ["property_id", "name", "location_label", "rtsp_url", "username", "password"] as const;

/** CM-01: add a camera with secure (write-only) credentials. */
export function NewCamera() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const preselected = useSearchParams().get("property_id") ?? "";
  const properties = useQuery(propertiesQuery);
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<NewCameraValues>({
    resolver: zodResolver(newCameraSchema),
    defaultValues: { property_id: preselected, name: "", location_label: "", rtsp_url: "", username: "", password: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const created = await camerasApi.create(values);
      // Do not keep the credentials in browser memory any longer than needed.
      reset({ property_id: values.property_id, name: "", location_label: "", rtsp_url: "", username: "", password: "" });
      await queryClient.invalidateQueries({ queryKey: ["cameras"] });
      router.push(`/homeowner/cameras/${created.id}?added=1`);
    } catch (error) {
      const apiFields = apiFieldErrors(error);
      const known = fields.filter((f) => apiFields[f]);
      known.forEach((f) => setError(f, { message: apiFields[f] }));
      // A duplicate is shown at the top as well, so it cannot be missed (CM-08).
      if (known.length === 0 || (error instanceof ApiError && error.code === "DUPLICATE_STREAM")) {
        setFormError(errorMessage(error));
      }
    }
  });

  if (properties.isPending) return <LoadingState />;
  if (properties.data?.length === 0) {
    return (
      <Alert tone="warning" title="Add a property first">
        Every camera belongs to one of your properties.{" "}
        <Link href="/homeowner/properties/new" className="font-medium underline">
          Add property
        </Link>
      </Alert>
    );
  }

  return (
    <>
      <PageHeader title="Add camera" description="Connect an IP camera at one of your properties." />
      <Card className="max-w-xl">
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          {formError && <Alert tone="error">{formError}</Alert>}
          <SelectField label="Property" error={errors.property_id?.message} {...register("property_id")}>
            <option value="">Choose a property…</option>
            {properties.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {p.city}
              </option>
            ))}
          </SelectField>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Camera name"
              placeholder="Front gate"
              error={errors.name?.message}
              {...register("name")}
            />
            <LocationField error={errors.location_label?.message} {...register("location_label")} />
          </div>
          <Alert tone="info">{credentialsNotice}</Alert>
          <CredentialFields register={register} errors={errors} />
          <div className="flex gap-2">
            <Button type="submit" loading={isSubmitting}>
              Add camera
            </Button>
            <Link href="/homeowner/cameras" className={secondaryLink}>
              Cancel
            </Link>
          </div>
        </form>
      </Card>
    </>
  );
}
