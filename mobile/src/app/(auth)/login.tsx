import { useRouter } from "expo-router";
import { AuthShell } from "@/components/auth-shell";
import { lockedRoute } from "@/features/auth/account-locked";
import { LoginForm } from "@/features/auth/login-form";

export default function LoginScreen() {
  const router = useRouter();
  return (
    <AuthShell>
      <LoginForm onLocked={(error, email) => router.push(lockedRoute(error, email))} />
    </AuthShell>
  );
}
