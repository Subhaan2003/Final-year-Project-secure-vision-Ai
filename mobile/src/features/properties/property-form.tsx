import { zodResolver } from "@hookform/resolvers/zod";
import { useRef, useState, type ComponentRef } from "react";
import { Controller, useForm } from "react-hook-form";
import { TextInput, View } from "react-native";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import { propertySchema, type PropertyValues } from "@/lib/validation/property";
import { space } from "@/theme/tokens";

const fieldNames = ["name", "address", "city"] as const;

/** UP-04: name, address and city of a property, with the web app's rules and messages. */
export function PropertyForm({
  defaultValues,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  defaultValues?: PropertyValues;
  submitLabel: string;
  onSubmit: (values: PropertyValues) => Promise<void>;
  onCancel?: () => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const addressRef = useRef<ComponentRef<typeof TextInput>>(null);
  const cityRef = useRef<ComponentRef<typeof TextInput>>(null);
  const {
    control,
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
      const known = fieldNames.filter((f) => fields[f]);
      known.forEach((f) => setError(f, { message: fields[f] }));
      if (known.length === 0) setFormError(errorMessage(error));
    }
  });

  return (
    <View style={{ gap: space.lg }}>
      {formError && <Alert tone="error">{formError}</Alert>}
      <Controller
        control={control}
        name="name"
        render={({ field }) => (
          <TextField
            label="Property name"
            placeholder="Home"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.name?.message}
            autoCapitalize="words"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => addressRef.current?.focus()}
          />
        )}
      />
      <Controller
        control={control}
        name="address"
        render={({ field }) => (
          <TextField
            ref={addressRef}
            label="Address"
            placeholder="House 12, Street 4, DHA Phase 5"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.address?.message}
            autoComplete="street-address"
            textContentType="fullStreetAddress"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => cityRef.current?.focus()}
          />
        )}
      />
      <Controller
        control={control}
        name="city"
        render={({ field }) => (
          <TextField
            ref={cityRef}
            label="City"
            placeholder="Lahore"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.city?.message}
            autoCapitalize="words"
            textContentType="addressCity"
            returnKeyType="done"
            onSubmitEditing={() => void submit()}
          />
        )}
      />
      <Button title={submitLabel} onPress={() => void submit()} loading={isSubmitting} />
      {onCancel && <Button title="Cancel" variant="secondary" onPress={onCancel} disabled={isSubmitting} />}
    </View>
  );
}
