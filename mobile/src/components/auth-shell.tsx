import { ShieldCheck } from "lucide-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";
import { Screen } from "@/components/ui/screen";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/theme/theme";
import { radius, space } from "@/theme/tokens";

/**
 * Sign-in screens (DESIGN.md 5 "Auth pages", mobile): only the logo above the card,
 * card full width minus 16px each side. Always dark (see ForceDarkTheme in the layout).
 */
export function AuthShell({ children }: { children: ReactNode }) {
  const { color } = useTheme();
  return (
    <Screen centered>
      <View
        accessible
        accessibilityLabel="Secure Vision AI"
        style={{ flexDirection: "row", alignItems: "center", gap: space.md, alignSelf: "center" }}
      >
        <ShieldCheck size={28} strokeWidth={1.5} color={color.text} />
        <Text variant="sectionTitle" style={{ letterSpacing: 1 }}>
          SECURE VISION AI
        </Text>
      </View>
      <View
        style={{
          backgroundColor: color.surface,
          borderColor: color.border,
          borderWidth: 1,
          borderRadius: radius.card,
          padding: space.xl,
          gap: space.lg,
        }}
      >
        {children}
      </View>
    </Screen>
  );
}
