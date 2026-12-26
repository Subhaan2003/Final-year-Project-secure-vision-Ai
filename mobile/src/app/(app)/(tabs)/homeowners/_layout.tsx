import { Stack } from "expo-router";
import { RoleGate } from "@/components/role-gate";
import { useStackOptions } from "@/components/stack-options";

/** Administrator: Homeowner accounts (UP-02), adding one and one account's details. */
export default function HomeownersLayout() {
  const screenOptions = useStackOptions();
  return (
    <RoleGate role="Administrator">
      <Stack screenOptions={screenOptions}>
        <Stack.Screen name="index" options={{ headerShown: false, title: "Homeowners" }} />
        <Stack.Screen name="new" options={{ title: "Add Homeowner" }} />
        <Stack.Screen name="[id]" options={{ title: "Homeowner" }} />
      </Stack>
    </RoleGate>
  );
}
