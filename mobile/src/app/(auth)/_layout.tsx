import { Redirect, Stack } from "expo-router";
import { useAuth } from "@/lib/auth/auth-context";
import { homePathFor } from "@/lib/auth/home";
import { ForceDarkTheme, useTheme } from "@/theme/theme";

function AuthStack() {
  const { color } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />;
}

/** Sign-in screens: always dark (DESIGN.md 5), and closed to signed-in users. */
export default function AuthLayout() {
  const { status, me } = useAuth();
  if (status === "signedIn") return <Redirect href={homePathFor(me?.user.role)} />;
  return (
    <ForceDarkTheme>
      <AuthStack />
    </ForceDarkTheme>
  );
}
