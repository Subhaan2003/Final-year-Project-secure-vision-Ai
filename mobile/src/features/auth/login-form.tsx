import { zodResolver } from "@hookform/resolvers/zod";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import { useRef, useState, type ComponentRef } from "react";
import { Controller, useForm } from "react-hook-form";
import { Pressable, TextInput, View } from "react-native";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { ApiError } from "@/lib/api/errors";
import { useAuth, type SignOutReason } from "@/lib/auth/auth-context";
import { webUrl } from "@/lib/config";
import { size } from "@/theme/tokens";

/** Same rules and messages as web/src/features/auth/login-form.tsx. */
const schema = z.object({
  email: z.string().trim().min(1, "Enter your email.").pipe(z.email("Enter a valid email address.")),
  password: z.string().min(1, "Enter your password."),
});
type FormValues = z.infer<typeof schema>;

const reasonMessages: Record<Exclude<SignOutReason, null>, string> = {
  expired: "Your session has expired. Please sign in again.",
  manual: "You have signed out.",
};

export function loginErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "INVALID_CREDENTIALS") return "Email or password is incorrect.";
    if (error.code === "ACCOUNT_DEACTIVATED") return error.message;
    if (error.code === "NETWORK_ERROR") return error.message;
  }
  return "Sign-in failed. Please try again.";
}

export function LoginForm({ onLocked }: { onLocked?: (error: ApiError) => void }) {
  const router = useRouter();
  const { login, signOutReason } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const forgotUrl = webUrl() ? `${webUrl()}/forgot-password` : null;

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "" } });

  const submitForm = handleSubmit(async ({ email, password }) => {
    setFormError(null);
    try {
      const outcome = await login(email, password);
      if (outcome === "totpRequired") router.push("/two-factor");
    } catch (error) {
      if (error instanceof ApiError && error.code === "ACCOUNT_LOCKED" && onLocked) {
        onLocked(error);
        return;
      }
      setFormError(error instanceof ApiError && error.code === "ACCOUNT_LOCKED" ? error.message : loginErrorMessage(error));
    }
  });

  return (
    <View style={{ gap: 16 }}>
      <View style={{ gap: 4 }}>
        <Text variant="screenTitle">Welcome back</Text>
        <Text tone="muted">Sign in to your secure workspace.</Text>
      </View>

      {signOutReason && !formError ? <Alert tone="info">{reasonMessages[signOutReason]}</Alert> : null}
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
            textContentType="username"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
        )}
      />
      <Controller
        control={control}
        name="password"
        render={({ field }) => (
          <TextField
            ref={passwordRef}
            label="Password"
            password
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={errors.password?.message}
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={() => void submitForm()}
          />
        )}
      />

      {forgotUrl ? (
        <Pressable
          accessibilityRole="link"
          onPress={() => Linking.openURL(forgotUrl)}
          style={{ alignSelf: "flex-end", minHeight: size.touchTarget, justifyContent: "center" }}
        >
          <Text variant="label" tone="accent">
            Forgot password?
          </Text>
        </Pressable>
      ) : null}

      <Button title="Sign in" loading={isSubmitting} onPress={() => void submitForm()} />

      <Text variant="small" tone="muted" style={{ textAlign: "center" }}>
        Accounts are created by the administrator. There is no public sign-up.
      </Text>
    </View>
  );
}
