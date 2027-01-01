import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState, type ComponentRef } from "react";
import { Controller, useForm, type Control, type FieldErrors } from "react-hook-form";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { changeCameraConnection, createCamera, updateCamera } from "@/lib/api/cameras";
import { ApiError } from "@/lib/api/errors";
import { propertiesApi } from "@/lib/api/properties";
import type { Camera, Property } from "@/lib/api/types";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import {
  cameraCredentialsSchema,
  cameraDetailsSchema,
  LOCATION_SUGGESTIONS,
  newCameraSchema,
  type CameraCredentialsValues,
  type CameraDetailsValues,
  type NewCameraValues,
} from "@/lib/validation/camera";
import { useTheme } from "@/theme/theme";
import { radius, space } from "@/theme/tokens";

export const credentialsNotice =
  "The RTSP address, username and password are sent once to the server and stored encrypted. " +
  "They are never shown again — to change them, replace them.";

export const propertiesQuery = { queryKey: ["properties"], queryFn: propertiesApi.list } as const;

/** A duplicate stream is shown at the top as well, so it cannot be missed (CM-08). */
const isDuplicate = (error: unknown) => error instanceof ApiError && error.code === "DUPLICATE_STREAM";

function Pill({ label, selected, onPress, role }: { label: string; selected: boolean; onPress: () => void; role: "radio" | "button" }) {
  const { color } = useTheme();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={role === "radio" ? { checked: selected } : undefined}
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => ({
        minHeight: 36,
        paddingHorizontal: space.md,
        borderRadius: radius.pill,
        justifyContent: "center",
        borderWidth: 1,
        borderColor: selected ? color.primary : color.border,
        backgroundColor: selected ? color.primary : color.surface,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Text variant="label" style={{ color: selected ? color.onPrimary : color.text }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** One of the Homeowner's properties (a phone-friendly version of the web's select). */
function PropertyPicker({
  properties,
  value,
  onChange,
  error,
}: {
  properties: Property[];
  value: string;
  onChange: (id: string) => void;
  error?: string;
}) {
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="label">Property</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Property" style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {properties.map((p) => (
          <Pill key={p.id} role="radio" label={`${p.name} — ${p.city}`} selected={p.id === value} onPress={() => onChange(p.id)} />
        ))}
      </View>
      {error ? (
        <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/** CM-07: location label with common suggestions to tap. */
function LocationField({
  value,
  onChange,
  onBlur,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  error?: string;
}) {
  return (
    <View style={{ gap: space.sm }}>
      <TextField
        label="Location"
        placeholder="e.g. Gate"
        value={value}
        onChangeText={onChange}
        onBlur={onBlur}
        error={error}
        autoComplete="off"
        autoCapitalize="words"
        hint="Optional. Shown in the camera list and live view."
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
        {LOCATION_SUGGESTIONS.map((l) => (
          <Pill key={l} role="button" label={l} selected={value === l} onPress={() => onChange(l)} />
        ))}
      </ScrollView>
    </View>
  );
}

/**
 * RTSP address, username and password. Values are sent to the API once and never
 * shown again, so these fields always start empty; nothing is stored on the phone.
 */
function CredentialFields<T extends CameraCredentialsValues>({
  control,
  errors,
  onDone,
}: {
  control: Control<T>;
  errors: FieldErrors<T>;
  onDone: () => void;
}) {
  // The generic keeps this usable by forms that contain other fields too.
  const ctl = control as unknown as Control<CameraCredentialsValues>;
  const err = errors as FieldErrors<CameraCredentialsValues>;
  const usernameRef = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const secretInput = { autoComplete: "off", autoCorrect: false, autoCapitalize: "none", spellCheck: false } as const;
  return (
    <>
      <Controller
        control={ctl}
        name="rtsp_url"
        render={({ field }) => (
          <TextField
            {...secretInput}
            label="RTSP address"
            placeholder="rtsp://<camera-ip>:554/stream1"
            hint="Find this in your camera's manual or app. Do not include the username or password."
            keyboardType="url"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={err.rtsp_url?.message}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => usernameRef.current?.focus()}
          />
        )}
      />
      <Controller
        control={ctl}
        name="username"
        render={({ field }) => (
          <TextField
            {...secretInput}
            ref={usernameRef}
            label="Camera username"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={err.username?.message}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
        )}
      />
      <Controller
        control={ctl}
        name="password"
        render={({ field }) => (
          <TextField
            {...secretInput}
            ref={passwordRef}
            password
            label="Camera password"
            textContentType="none"
            importantForAutofill="no"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={err.password?.message}
            returnKeyType="done"
            onSubmitEditing={onDone}
          />
        )}
      />
    </>
  );
}

const emptyCredentials = { rtsp_url: "", username: "", password: "" };

/** CM-01 / CM-08: add a camera with write-only connection details (as on the web). */
export function NewCameraForm({
  properties,
  propertyId,
  onAdded,
  onCancel,
}: {
  properties: Property[];
  propertyId?: string;
  onAdded: (camera: Camera) => Promise<void>;
  onCancel: () => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const preselected = properties.some((p) => p.id === propertyId) ? propertyId! : properties.length === 1 ? properties[0].id : "";
  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<NewCameraValues>({
    resolver: zodResolver(newCameraSchema),
    defaultValues: { property_id: preselected, name: "", location_label: "", ...emptyCredentials },
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const created = await createCamera(values);
      // Do not keep the connection details in memory any longer than needed.
      reset({ property_id: values.property_id, name: "", location_label: "", ...emptyCredentials });
      await onAdded(created);
    } catch (error) {
      const fields = apiFieldErrors(error);
      const known = (["property_id", "name", "location_label", "rtsp_url", "username", "password"] as const).filter(
        (f) => fields[f],
      );
      known.forEach((f) => setError(f, { message: fields[f] }));
      if (known.length === 0 || isDuplicate(error)) setFormError(errorMessage(error));
    }
  });

  return (
    <View style={{ gap: space.lg }}>
      {formError && <Alert tone="error">{formError}</Alert>}
      <Controller
        control={control}
        name="property_id"
        render={({ field }) => (
          <PropertyPicker properties={properties} value={field.value} onChange={field.onChange} error={errors.property_id?.message} />
        )}
      />
      <Controller
        control={control}
        name="name"
        render={({ field }) => (
          <TextField
            label="Camera name"
            placeholder="Front gate"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.name?.message}
            autoCapitalize="words"
          />
        )}
      />
      <Controller
        control={control}
        name="location_label"
        render={({ field }) => (
          <LocationField value={field.value ?? ""} onChange={field.onChange} onBlur={field.onBlur} error={errors.location_label?.message} />
        )}
      />
      <Alert tone="info">{credentialsNotice}</Alert>
      <CredentialFields control={control} errors={errors} onDone={() => void submit()} />
      <Button title="Add camera" onPress={() => void submit()} loading={isSubmitting} />
      <Button title="Cancel" variant="secondary" onPress={onCancel} disabled={isSubmitting} />
    </View>
  );
}

/** CM-02 / CM-07: change a camera's name, location or property. */
export function CameraDetailsForm({
  camera,
  onSaved,
  onCancel,
}: {
  camera: Camera;
  onSaved: (updated: Camera) => Promise<void>;
  onCancel: () => void;
}) {
  const properties = useQuery(propertiesQuery);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CameraDetailsValues>({
    resolver: zodResolver(cameraDetailsSchema),
    defaultValues: { name: camera.name, location_label: camera.location_label ?? "", property_id: camera.property_id },
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSaved(await updateCamera(camera.id, values));
    } catch (error) {
      const fields = apiFieldErrors(error);
      const known = (["name", "location_label", "property_id"] as const).filter((f) => fields[f]);
      known.forEach((f) => setError(f, { message: fields[f] }));
      if (known.length === 0 || isDuplicate(error)) setFormError(errorMessage(error));
    }
  });

  return (
    <View style={{ gap: space.lg }}>
      <Text variant="sectionTitle">Edit camera</Text>
      {formError && <Alert tone="error">{formError}</Alert>}
      <Controller
        control={control}
        name="name"
        render={({ field }) => (
          <TextField
            label="Camera name"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.name?.message}
            autoCapitalize="words"
          />
        )}
      />
      <Controller
        control={control}
        name="location_label"
        render={({ field }) => (
          <LocationField value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={errors.location_label?.message} />
        )}
      />
      {properties.data && (
        <Controller
          control={control}
          name="property_id"
          render={({ field }) => (
            <PropertyPicker
              properties={properties.data}
              value={field.value}
              onChange={field.onChange}
              error={errors.property_id?.message}
            />
          )}
        />
      )}
      {properties.isError && <Alert tone="error">{errorMessage(properties.error)}</Alert>}
      <Button title="Save changes" onPress={() => void submit()} loading={isSubmitting} />
      <Button title="Cancel" variant="secondary" onPress={onCancel} disabled={isSubmitting} />
    </View>
  );
}

/**
 * CM-06: send new connection details. The fields always start empty (saved values
 * are never sent to the phone). The on-premises machine tests the new details, and
 * they replace the old ones only if the test passes.
 */
export function UpdateConnectionForm({
  camera,
  onSubmitted,
  onCancel,
}: {
  camera: Camera;
  onSubmitted: (updated: Camera) => Promise<void>;
  onCancel: () => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CameraCredentialsValues>({
    resolver: zodResolver(cameraCredentialsSchema),
    defaultValues: emptyCredentials,
  });

  const submit = handleSubmit(async (details) => {
    setFormError(null);
    try {
      const updated = await changeCameraConnection(camera.id, details);
      reset(emptyCredentials); // do not keep the secrets on the phone
      await onSubmitted(updated);
    } catch (error) {
      const fields = apiFieldErrors(error);
      const known = (["rtsp_url", "username", "password"] as const).filter((f) => fields[f]);
      known.forEach((f) => setError(f, { message: fields[f] }));
      if (known.length === 0 || isDuplicate(error)) setFormError(errorMessage(error));
    }
  });

  return (
    <View style={{ gap: space.lg }}>
      <Text variant="sectionTitle">Update connection details</Text>
      <Alert tone="info">
        The new details are tested by the machine at your home first. They replace the current ones only if the test
        succeeds. Saved details are never shown.
      </Alert>
      {formError && <Alert tone="error">{formError}</Alert>}
      <CredentialFields control={control} errors={errors} onDone={() => void submit()} />
      <Button title="Test and save" onPress={() => void submit()} loading={isSubmitting} />
      <Button
        title="Cancel"
        variant="secondary"
        disabled={isSubmitting}
        onPress={() => {
          reset(emptyCredentials);
          onCancel();
        }}
      />
    </View>
  );
}
