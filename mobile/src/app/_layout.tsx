import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { AuthProvider } from "@/lib/auth/auth-context";
import { useAppFonts } from "@/theme/fonts";
import { ThemeProvider, useTheme } from "@/theme/theme";

function ThemedStack() {
  const { scheme, color } = useTheme();
  return (
    <>
      {/* DESIGN.md 10.2: dark icons in light mode, light icons in dark mode. */}
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />
    </>
  );
}

export default function RootLayout() {
  const fontsReady = useAppFonts();
  if (!fontsReady) return null;
  return (
    <ThemeProvider>
      <AuthProvider>
        <ThemedStack />
      </AuthProvider>
    </ThemeProvider>
  );
}
