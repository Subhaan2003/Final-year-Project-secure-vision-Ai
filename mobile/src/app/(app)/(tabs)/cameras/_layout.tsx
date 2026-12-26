import { Stack } from "expo-router";
import { RoleGate } from "@/components/role-gate";
import { useTheme } from "@/theme/theme";
import { fontFamily } from "@/theme/tokens";

/** Cameras tab: the list, adding a camera, and a camera's details with a back button (DESIGN.md 10.4). */
export default function CamerasLayout() {
  const { color } = useTheme();
  return (
    <RoleGate role="Homeowner">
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
      <Stack.Screen name="index" options={{ headerShown: false, title: "Cameras" }} />
      <Stack.Screen name="new" options={{ title: "Add camera" }} />
      <Stack.Screen name="[id]" options={{ title: "Camera" }} />
      </Stack>
    </RoleGate>
  );
}
