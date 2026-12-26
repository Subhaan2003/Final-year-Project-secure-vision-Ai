import { RoleGate } from "@/components/role-gate";
import { Screen } from "@/components/ui/screen";
import { PlatformSettingsView } from "@/features/admin/platform-settings";

export default function SettingsScreen() {
  return (
    <RoleGate role="Administrator">
      <Screen edges={["top", "left", "right"]}>
        <PlatformSettingsView />
      </Screen>
    </RoleGate>
  );
}
