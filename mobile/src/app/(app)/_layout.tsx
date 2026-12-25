import { Redirect, Stack } from "expo-router";
import { LoadingScreen } from "@/components/ui/loading";
import { AdministratorNotice } from "@/features/auth/administrator-notice";
import { useAuth } from "@/lib/auth/auth-context";
import { useTheme } from "@/theme/theme";

/**
 * Screens after sign-in, for Homeowners only (UP-03). Signed-out users go to the
 * sign-in screen; Administrators are told to use the web app. The API enforces the
 * same roles on every endpoint.
 */
export default function AppLayout() {
  const { status, me } = useAuth();
  const { color } = useTheme();
  if (status === "loading") return <LoadingScreen />;
  if (status === "signedOut") return <Redirect href="/login" />;
  if (me?.user.role === "Administrator") return <AdministratorNotice />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />;
}
