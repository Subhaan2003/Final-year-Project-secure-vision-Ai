import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { View } from "react-native";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import { homeownerSchema, type HomeownerInput, type HomeownerValues } from "@/lib/validation/homeowner";
import { space } from "@/theme/tokens";

const fields = ["full_name", "email", "phone"] as const;

/** Full name, email and phone, used to create and edit Homeowners (as on the web). */
export function HomeownerForm({
  defaultValues,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  defaultValues?: HomeownerInput;
  submitLabel: string;
  onSubmit: (values: HomeownerValues) => Promise<void>;
  onCancel: () => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    control,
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
      const apiFields = apiFieldErrors(error);
      const known = fields.filter((f) => apiFields[f]);
      known.forEach((f) => setError(f, { message: apiFields[f] }));
      if (known.length === 0) setFormError(errorMessage(error));
    }
  });

  return (
    <View style={{ gap: space.lg }}>
      {formError && <Alert tone="error">{formError}</Alert>}
      <Controller
        control={control}
        name="full_name"
        render={({ field }) => (
          <TextField
            label="Full name"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.full_name?.message}
            autoComplete="off"
            autoCapitalize="words"
          />
        )}
      />
      <Controller
        control={control}
        name="email"
        render={({ field }) => (
          <TextField
            label="Email"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.email?.message}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
          />
        )}
      />
      <Controller
        control={control}
        name="phone"
        render={({ field }) => (
          <TextField
            label="Phone"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.phone?.message}
            placeholder="+92 300 1234567"
            keyboardType="phone-pad"
            autoComplete="off"
          />
        )}
      />
      <Button title={submitLabel} onPress={() => void submit()} loading={isSubmitting} />
      <Button title="Cancel" variant="secondary" onPress={onCancel} disabled={isSubmitting} />
    </View>
  );
}
