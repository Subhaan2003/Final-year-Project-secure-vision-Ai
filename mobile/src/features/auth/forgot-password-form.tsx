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
import { requestPasswordReset } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/errors";

/** Same rule and messages as web/src/features/auth/forgot-password-form.tsx. */
const schema = z.object({
  email: z.string().trim().min(1, "Enter your email.").pipe(z.email("Enter a valid email address.")),
});
type FormInput = z.input<typeof schema>;
type FormValues = z.output<typeof schema>;

/**
 * UP-07: ask for a reset link. The link is emailed (single use, 15 minutes) and opens
 * the web page where the new password is set; the app never sees the link or token.
 */
export function ForgotPasswordForm({ email: initialEmail = "" }: { email?: string }) {
  const router = useRouter();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormValues>({ resolver: zodResolver(schema), defaultValues: { email: initialEmail } });

  const submit = handleSubmit(async ({ email }) => {
    setFormError(null);
    try {
      await requestPasswordReset(email);
      setSentTo(email);
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : "Something went wrong. Please try again.");
    }
  });

  const backToSignIn = () => router.dismissTo("/login");

  if (sentTo) {
    return (
      <View style={{ gap: 16 }}>
        <Text variant="screenTitle">Check your email</Text>
        <Alert tone="success">
          {`If an account exists for ${sentTo}, we have sent a link to reset the password. The link works once and expires in 15 minutes.`}
        </Alert>
        <Button title="Back to sign in" onPress={backToSignIn} />
      </View>
    );
  }

  return (
    <View style={{ gap: 16 }}>
      <View style={{ gap: 4 }}>
        <Text variant="screenTitle">Forgot your password?</Text>
        <Text tone="muted">Enter the email for your account and we will send you a link to reset your password.</Text>
      </View>
      {formError ? <Alert tone="error">{formError}</Alert> : null}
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
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="send"
            onSubmitEditing={() => void submit()}
          />
        )}
      />
      <Button title="Send reset link" loading={isSubmitting} onPress={() => void submit()} />
      <Button title="Back to sign in" variant="secondary" onPress={backToSignIn} />
    </View>
  );
}
