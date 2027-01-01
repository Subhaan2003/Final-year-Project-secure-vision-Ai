import { Redirect, Stack } from "expo-router";
import { LoadingScreen } from "@/components/ui/loading";
import { useAuth } from "@/lib/auth/auth-context";
import { useTheme } from "@/theme/theme";

/**
 * Screens after sign-in. Signed-out users go to the sign-in screen. Homeowners and
 * Administrators get their own tabs (UP-03); the API enforces the same roles on
 * every endpoint.
 *
 * The tabs live in (tabs); full-screen live view (LM-07) opens above them without
 * the tab bar.
 */
export default function AppLayout() {
  const { status } = useAuth();
  const { color } = useTheme();
  if (status === "loading") return <LoadingScreen />;
  if (status === "signedOut") return <Redirect href="/login" />;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen
        name="watch/[id]"
        options={{ presentation: "fullScreenModal", animation: "fade", contentStyle: { backgroundColor: color.bg } }}
      />
    </Stack>
  );
}
