import { zodResolver } from "@hookform/resolvers/zod";
import { useRef, useState, type ComponentRef } from "react";
import { Controller, useForm } from "react-hook-form";
import { TextInput, View } from "react-native";
import type { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { updateProfile } from "@/lib/api/auth";
import type { User } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import { profileSchema } from "@/lib/validation/account";
import { space } from "@/theme/tokens";

type ProfileValues = z.output<ReturnType<typeof profileSchema>>;
type Notice = { tone: "success" | "error"; text: string } | null;

/** UP-05: the signed-in user edits their full name and phone (as on the web). */
export function ProfileForm({ user }: { user: User }) {
  const { applyMe } = useAuth();
  const isHomeowner = user.role === "Homeowner";
  const [notice, setNotice] = useState<Notice>(null);
  const phoneRef = useRef<ComponentRef<typeof TextInput>>(null);
  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema(isHomeowner)),
    defaultValues: { full_name: user.full_name, phone: user.phone },
  });

  const submitForm = handleSubmit(async (values) => {
    setNotice(null);
    try {
      const updated = await updateProfile(values);
      reset({ full_name: updated.user.full_name, phone: updated.user.phone });
      applyMe(updated);
      setNotice({ tone: "success", text: "Your profile has been updated." });
    } catch (error) {
      const fields = apiFieldErrors(error);
      const known = (["full_name", "phone"] as const).filter((f) => fields[f]);
      known.forEach((f) => setError(f, { message: fields[f] }));
      if (known.length === 0) setNotice({ tone: "error", text: errorMessage(error) });
    }
  });

  return (
    <View style={{ gap: space.lg }}>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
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
            autoComplete="name"
            textContentType="name"
            autoCapitalize="words"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => phoneRef.current?.focus()}
          />
        )}
      />
      <TextField
        label="Email"
        value={user.email}
        editable={false}
        hint="Only an Administrator can change your email address."
      />
      <Controller
        control={control}
        name="phone"
        render={({ field }) => (
          <TextField
            ref={phoneRef}
            label={isHomeowner ? "Phone" : "Phone (optional)"}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.phone?.message}
            placeholder="+92 300 1234567"
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            returnKeyType="done"
            onSubmitEditing={() => void submitForm()}
          />
        )}
      />
      <Button title="Save profile" onPress={() => void submitForm()} loading={isSubmitting} disabled={!isDirty} />
    </View>
  );
}
