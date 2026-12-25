import { Redirect, Stack } from "expo-router";
import { LoadingScreen } from "@/components/ui/loading";
import { useAuth } from "@/lib/auth/auth-context";
import { useTheme } from "@/theme/theme";

/** Screens after sign-in. Signed-out users are sent to the sign-in screen. */
export default function AppLayout() {
  const { status } = useAuth();
  const { color } = useTheme();
  if (status === "loading") return <LoadingScreen />;
  if (status === "signedOut") return <Redirect href="/login" />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />;
}
