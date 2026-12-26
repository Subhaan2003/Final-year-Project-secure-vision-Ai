import { View } from "react-native";
import { RoleGate } from "@/components/role-gate";
import { Card } from "@/components/ui/card";
import { Screen } from "@/components/ui/screen";
import { Text } from "@/components/ui/text";
import { AuditLogList } from "@/features/admin/audit-log";
import { space } from "@/theme/tokens";

export default function AuditLogScreen() {
  return (
    <RoleGate role="Administrator">
      <Screen edges={["top", "left", "right"]}>
        <View style={{ gap: space.xs }}>
          <Text variant="screenTitle">Audit log</Text>
          <Text tone="muted">Every Administrator change to Homeowner accounts and platform settings.</Text>
        </View>
        <Card>
          <AuditLogList />
        </Card>
      </Screen>
    </RoleGate>
  );
}
