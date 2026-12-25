import { View } from "react-native";
import { Button } from "@/components/ui/button";
import { Screen } from "@/components/ui/screen";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/lib/auth/auth-context";

export default function HomeScreen() {
  const { me, logout } = useAuth();
  return (
    <Screen>
      <View style={{ gap: 4 }}>
        <Text variant="screenTitle">{me?.user.full_name}</Text>
        <Text tone="muted">{me?.user.email}</Text>
      </View>
      <Button title="Sign out" variant="secondary" onPress={logout} />
    </Screen>
  );
}
