import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { View } from "react-native";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { ApiError } from "@/lib/api/errors";
import { useAuth } from "@/lib/auth/auth-context";
import { fontFamily } from "@/theme/tokens";
import { lockedRoute } from "./account-locked";

/** Same rule and message as web/src/features/auth/two-factor-form.tsx. */
export const totpCodeSchema = z
  .string()
  .transform((v) => v.replace(/\s/g, ""))
  .pipe(z.string().regex(/^\d{6}$/, "Enter the 6-digit code from your authenticator app."));

const schema = z.object({ code: totpCodeSchema });
type FormInput = z.input<typeof schema>;
type FormValues = z.output<typeof schema>;

/** UP-10: the second sign-in step for accounts with two-factor authentication on. */
export function TwoFactorForm() {
  const router = useRouter();
  const { pendingMfaToken, verifyTotp, cancelTotp } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);

  const {
    control,
    handleSubmit,
    resetField,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormValues>({ resolver: zodResolver(schema), defaultValues: { code: "" } });

  const submitForm = handleSubmit(async ({ code }) => {
    setFormError(null);
    try {
      await verifyTotp(code);
    } catch (error) {
      if (error instanceof ApiError && error.code === "ACCOUNT_LOCKED") {
        cancelTotp();
        router.replace(lockedRoute(error));
      } else if (error instanceof ApiError && error.code === "MFA_EXPIRED") {
        cancelTotp();
        setExpired(true);
      } else if (error instanceof ApiError && error.code === "INVALID_TOTP_CODE") {
        setFormError("That code is not correct. Check your authenticator app and try again.");
        resetField("code");
        setFocus("code");
      } else {
        setFormError(error instanceof ApiError ? error.message : "Verification failed. Please try again.");
      }
    }
  });

  const backToSignIn = () => {
    cancelTotp();
    router.replace("/login");
  };

  if (!pendingMfaToken || expired) {
    return (
      <View style={{ gap: 16 }}>
        <Text variant="screenTitle">Two-factor authentication</Text>
        <Alert tone="warning">
          {expired
            ? "Your sign-in attempt has expired. Please sign in again."
            : "Start by signing in with your email and password."}
        </Alert>
        <Button title="Back to sign in" onPress={backToSignIn} />
      </View>
    );
  }

  return (
    <View style={{ gap: 16 }}>
      <View style={{ gap: 4 }}>
        <Text variant="screenTitle">Two-factor authentication</Text>
        <Text tone="muted">Open your authenticator app and enter the 6-digit code for Secure Vision AI.</Text>
      </View>
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <Controller
        control={control}
        name="code"
        render={({ field }) => (
          <TextField
            ref={field.ref}
            label="Authentication code"
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.code?.message}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={7}
            autoFocus
            placeholder="123456"
            returnKeyType="done"
            onSubmitEditing={() => void submitForm()}
            style={{ textAlign: "center", fontFamily: fontFamily.mono, fontSize: 20, letterSpacing: 6 }}
          />
        )}
      />
      <Button title="Verify" loading={isSubmitting} onPress={() => void submitForm()} />
      <Button title="Use a different account" variant="secondary" onPress={backToSignIn} />
    </View>
  );
}
