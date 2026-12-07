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
import { ApiError } from "@/lib/api/errors";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import {
  cameraCredentialsSchema,
  cameraDetailsSchema,
  type CameraCredentialsValues,
  type CameraDetailsValues,
} from "@/lib/validation/camera";
import { CredentialFields, LocationField } from "./camera-parts";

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
 * CM-06: send new connection details. Fields always start empty (stored
 * values are never sent to the browser). The new details are tested by the
 * on-premises machine and only replace the old ones if the test passes.
 */
export function UpdateConnectionForm({
  camera,
  onSubmitted,
  onCancel,
}: {
  camera: Camera;
  onSubmitted: (updated: Camera) => void;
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

  const onSubmit = handleSubmit(async (details) => {
    setFormError(null);
    try {
      const updated = await camerasApi.changeConnection(camera.id, details);
      reset(empty); // do not keep the secrets in the browser
      onSubmitted(updated);
    } catch (error) {
      const fields = apiFieldErrors(error);
      const known = (["rtsp_url", "username", "password"] as const).filter((f) => fields[f]);
      known.forEach((f) => setError(f, { message: fields[f] }));
      if (known.length === 0 || (error instanceof ApiError && error.code === "DUPLICATE_STREAM")) {
        setFormError(errorMessage(error));
      }
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <h2 className="text-lg font-semibold">Update connection details</h2>
      <Alert tone="info">
        The new details are tested by the machine at your home first. They replace the current ones
        only if the test succeeds. Saved details are never shown.
      </Alert>
      {formError && <Alert tone="error">{formError}</Alert>}
      <CredentialFields register={register} errors={errors} />
      <div className="flex gap-2">
        <Button type="submit" loading={isSubmitting}>
          Test and save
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
