"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { propertiesQuery } from "@/features/properties/queries";
import { camerasApi } from "@/lib/api/endpoints/cameras";
import type { Camera } from "@/lib/api/types";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import {
  cameraCredentialsSchema,
  cameraDetailsSchema,
  type CameraCredentialsValues,
  type CameraDetailsValues,
} from "@/lib/validation/camera";
import { CredentialFields, credentialsNotice, LocationField } from "./camera-parts";

/** CM-02: change a camera's name or property. */
export function CameraDetailsForm({
  camera,
  onSaved,
  onCancel,
}: {
  camera: Camera;
  onSaved: (updated: Camera) => void;
  onCancel: () => void;
}) {
  const properties = useQuery(propertiesQuery);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CameraDetailsValues>({
    resolver: zodResolver(cameraDetailsSchema),
    defaultValues: { name: camera.name, location_label: camera.location_label ?? "", property_id: camera.property_id },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      onSaved(await camerasApi.update(camera.id, values));
    } catch (error) {
      const fields = apiFieldErrors(error);
      const known = (["name", "location_label", "property_id"] as const).filter((f) => fields[f]);
      known.forEach((f) => setError(f, { message: fields[f] }));
      if (known.length === 0) setFormError(errorMessage(error));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {formError && <Alert tone="error">{formError}</Alert>}
      <TextField label="Camera name" error={errors.name?.message} {...register("name")} />
      <LocationField error={errors.location_label?.message} {...register("location_label")} />
      <SelectField label="Property" error={errors.property_id?.message} {...register("property_id")}>
        {properties.data?.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} — {p.city}
          </option>
        ))}
      </SelectField>
      <div className="flex gap-2">
        <Button type="submit" loading={isSubmitting}>
          Save changes
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

const empty = { rtsp_url: "", username: "", password: "" };

/**
 * CM-02: replace the RTSP address and credentials. Fields always start
 * empty: the stored values are never sent to the browser.
 */
export function ReplaceCredentialsForm({
  camera,
  onSaved,
  onCancel,
}: {
  camera: Camera;
  onSaved: (updated: Camera) => void;
  onCancel: () => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CameraCredentialsValues>({
    resolver: zodResolver(cameraCredentialsSchema),
    defaultValues: empty,
  });

  const onSubmit = handleSubmit(async (credentials) => {
    setFormError(null);
    try {
      const updated = await camerasApi.update(camera.id, { credentials });
      reset(empty);
      onSaved(updated);
    } catch (error) {
      const fields = apiFieldErrors(error);
      const known = (["rtsp_url", "username", "password"] as const).filter(
        (f) => fields[`credentials.${f}`],
      );
      known.forEach((f) => setError(f, { message: fields[`credentials.${f}`] }));
      if (known.length === 0) setFormError(errorMessage(error));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <Alert tone="info">{credentialsNotice}</Alert>
      {formError && <Alert tone="error">{formError}</Alert>}
      <CredentialFields register={register} errors={errors} />
      <div className="flex gap-2">
        <Button type="submit" loading={isSubmitting}>
          Save new credentials
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            reset(empty);
            onCancel();
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
