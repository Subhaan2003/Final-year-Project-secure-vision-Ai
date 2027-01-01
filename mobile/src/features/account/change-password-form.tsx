import { zodResolver } from "@hookform/resolvers/zod";
import { Check } from "lucide-react-native";
import { useRef, useState, type ComponentRef } from "react";
import { Controller, useForm } from "react-hook-form";
import { TextInput, View } from "react-native";
import type { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { changePassword } from "@/lib/api/auth";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import { changePasswordSchema, passwordRules } from "@/lib/validation/account";
import { useTheme } from "@/theme/theme";
import { space } from "@/theme/tokens";

type FormValues = z.infer<typeof changePasswordSchema>;
type Notice = { tone: "success" | "error"; text: string } | null;

const empty: FormValues = { current_password: "", new_password: "", confirm_password: "" };

function PasswordRules() {
  const { color } = useTheme();
  return (
    <View accessibilityLabel={`Password rules: ${passwordRules.join(", ")}`} accessible style={{ gap: 2 }}>
      {passwordRules.map((rule) => (
        <View key={rule} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <Check size={14} strokeWidth={1.5} color={color.textMuted} />
          <Text variant="small" tone="muted">
            {rule}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** UP-05: change password; the current password is required (as on the web). */
export function ChangePasswordForm() {
  const [notice, setNotice] = useState<Notice>(null);
  const newRef = useRef<ComponentRef<typeof TextInput>>(null);
  const confirmRef = useRef<ComponentRef<typeof TextInput>>(null);
  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(changePasswordSchema), defaultValues: empty });

  const submitForm = handleSubmit(async ({ current_password, new_password }) => {
    setNotice(null);
    try {
      await changePassword({ current_password, new_password });
      reset(empty);
      setNotice({ tone: "success", text: "Your password has been changed. Other devices have been signed out." });
    } catch (error) {
      const fields = apiFieldErrors(error);
      const known = (["current_password", "new_password"] as const).filter((f) => fields[f]);
      known.forEach((f) => setError(f, { message: fields[f] }));
      if (known.length === 0) setNotice({ tone: "error", text: errorMessage(error) });
    }
  });

  return (
    <View style={{ gap: space.lg }}>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      <Controller
        control={control}
        name="current_password"
        render={({ field }) => (
          <TextField
            label="Current password"
            password
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.current_password?.message}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => newRef.current?.focus()}
          />
        )}
      />
      <Controller
        control={control}
        name="new_password"
        render={({ field }) => (
          <TextField
            ref={newRef}
            label="New password"
            password
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.new_password?.message}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => confirmRef.current?.focus()}
          />
        )}
      />
      <PasswordRules />
      <Controller
        control={control}
        name="confirm_password"
        render={({ field }) => (
          <TextField
            ref={confirmRef}
            label="Confirm new password"
            password
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.confirm_password?.message}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="done"
            onSubmitEditing={() => void submitForm()}
          />
        )}
      />
      <Button title="Change password" onPress={() => void submitForm()} loading={isSubmitting} />
    </View>
  );
}
