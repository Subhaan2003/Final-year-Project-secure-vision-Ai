import { useRouter } from "expo-router";
import { View } from "react-native";
import { ThemeChoice } from "@/components/theme-choice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Screen } from "@/components/ui/screen";
import { Text } from "@/components/ui/text";
import { PreviewChip } from "@/features/preview/common";
import { useAuth } from "@/lib/auth/auth-context";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text variant="small" tone="muted">
        {label}
      </Text>
      <Text>{value}</Text>
    </View>
  );
}

/** The signed-in user's account: who is signed in, properties (Homeowners), theme and sign out. */
export default function AccountScreen() {
  const { me, logout } = useAuth();
  const router = useRouter();
  if (!me) return null;
  const { user } = me;
  return (
    <Screen edges={["top", "left", "right"]}>
      <Text variant="screenTitle">Account</Text>
      <Card>
        <Row label="Name" value={user.full_name} />
        <Row label="Email" value={user.email} />
        {user.phone ? <Row label="Phone" value={user.phone} /> : null}
        <Row label="Two-factor authentication" value={user.totp_enabled ? "On" : "Off"} />
        <Button title="Edit profile" variant="secondary" onPress={() => router.push("/account/profile")} />
        <Button title="Change password" variant="secondary" onPress={() => router.push("/account/password")} />
        <Button
          title="Two-factor authentication"
          variant="secondary"
          onPress={() => router.push("/account/security")}
        />
      </Card>
      {user.role === "Homeowner" && (
        <Card>
          <Text variant="sectionTitle">Properties</Text>
          <Text variant="small" tone="muted">
            The homes you monitor, with their cameras.
          </Text>
          <Button title="Your properties" variant="secondary" onPress={() => router.push("/account/properties")} />
        </Card>
      )}
      {user.role === "Homeowner" && (
        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text variant="sectionTitle">AI setup</Text>
            <PreviewChip />
          </View>
          <Button title="Zones" variant="secondary" onPress={() => router.push("/account/zones")} />
          <Button title="AI settings" variant="secondary" onPress={() => router.push("/account/ai-settings")} />
        </Card>
      )}
      <Card>
        <Text variant="sectionTitle">Theme</Text>
        <ThemeChoice />
      </Card>
      <Button title="Sign out" variant="secondary" onPress={logout} />
    </Screen>
  );
}
