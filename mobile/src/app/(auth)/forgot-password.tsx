import { useLocalSearchParams } from "expo-router";
import { AuthShell } from "@/components/auth-shell";
import { ForgotPasswordForm } from "@/features/auth/forgot-password-form";

export default function ForgotPasswordScreen() {
  const { email } = useLocalSearchParams<{ email?: string }>();
  return (
    <AuthShell>
      <ForgotPasswordForm email={email} />
    </AuthShell>
  );
}
