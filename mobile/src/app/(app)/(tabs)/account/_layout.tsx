import { Stack } from "expo-router";
import { useTheme } from "@/theme/theme";
import { fontFamily } from "@/theme/tokens";

/** Account tab: the account summary, plus profile, password, two-factor (UP-10), property (UP-04) and preview (zones, AI settings) screens with a back button. */
export default function AccountLayout() {
  const { color } = useTheme();
  return (
    <Stack
      screenOptions={{
        contentStyle: { backgroundColor: color.bg },
        headerStyle: { backgroundColor: color.surface },
        headerTintColor: color.text,
        headerTitleStyle: { fontFamily: fontFamily.semibold },
        headerShadowVisible: false,
        headerBackButtonDisplayMode: "minimal",
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false, title: "Account" }} />
      <Stack.Screen name="profile" options={{ title: "Edit profile" }} />
      <Stack.Screen name="password" options={{ title: "Change password" }} />
      <Stack.Screen name="security" options={{ title: "Two-factor authentication" }} />
      <Stack.Screen name="properties/index" options={{ title: "Properties" }} />
      <Stack.Screen name="properties/new" options={{ title: "Add property" }} />
      <Stack.Screen name="properties/[id]" options={{ title: "Property" }} />
      <Stack.Screen name="zones" options={{ title: "Zones" }} />
      <Stack.Screen name="ai-settings" options={{ title: "AI settings" }} />
    </Stack>
  );
}
