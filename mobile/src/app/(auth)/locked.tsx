import { useLocalSearchParams } from "expo-router";
import { AuthShell } from "@/components/auth-shell";
import { AccountLocked } from "@/features/auth/account-locked";

export default function LockedScreen() {
  const { until, email } = useLocalSearchParams<{ until?: string; email?: string }>();
  return (
    <AuthShell>
      <AccountLocked until={until} email={email} />
    </AuthShell>
  );
}
