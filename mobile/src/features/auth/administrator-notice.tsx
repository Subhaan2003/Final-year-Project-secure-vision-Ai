import { MonitorSmartphone } from "lucide-react-native";
import { View } from "react-native";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Screen } from "@/components/ui/screen";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/lib/auth/auth-context";
import { useTheme } from "@/theme/theme";

/**
 * The mobile app is for Homeowners. Administrators manage Homeowner accounts and
 * platform settings in the web app, so they only see this notice here.
 */
export function AdministratorNotice() {
  const { me, logout } = useAuth();
  const { color } = useTheme();
  return (
    <Screen centered>
      <View style={{ alignItems: "center", gap: 12 }}>
        <MonitorSmartphone size={32} strokeWidth={1.5} color={color.textMuted} />
        <Text variant="screenTitle" style={{ textAlign: "center" }}>
          Please use the web app
        </Text>
      </View>
      <Alert tone="info">
        {`You are signed in as an Administrator (${me?.user.email}). The mobile app is for Homeowners. Manage Homeowner accounts and platform settings in the web app.`}
      </Alert>
      <Button title="Sign out" onPress={logout} />
    </Screen>
  );
}
