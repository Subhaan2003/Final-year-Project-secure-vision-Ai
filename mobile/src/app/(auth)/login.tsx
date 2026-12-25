import { AuthShell } from "@/components/auth-shell";
import { LoginForm } from "@/features/auth/login-form";

export default function LoginScreen() {
  return (
    <AuthShell>
      <LoginForm />
    </AuthShell>
  );
}
