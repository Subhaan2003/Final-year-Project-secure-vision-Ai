import { AuthShell } from "@/components/auth-shell";
import { TwoFactorForm } from "@/features/auth/two-factor-form";

export default function TwoFactorScreen() {
  return (
    <AuthShell>
      <TwoFactorForm />
    </AuthShell>
  );
}
