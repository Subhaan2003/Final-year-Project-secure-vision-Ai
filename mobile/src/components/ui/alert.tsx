import { CircleAlert, CircleCheck, Info } from "lucide-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";
import { useTheme } from "@/theme/theme";
import { radius, space } from "@/theme/tokens";
import { Text } from "./text";

type Tone = "info" | "error" | "success" | "warning";

/** A message banner: soft status tint, coloured icon, text in the main colour. */
export function Alert({ tone = "info", children }: { tone?: Tone; children: ReactNode }) {
  const { color } = useTheme();
  const accent = {
    info: color.accent,
    error: color.danger,
    success: color.success,
    warning: color.warning,
  }[tone];
  const Icon = tone === "error" || tone === "warning" ? CircleAlert : tone === "success" ? CircleCheck : Info;
  return (
    <View
      accessibilityRole="alert"
      style={{
        flexDirection: "row",
        gap: space.sm,
        padding: space.md,
        borderRadius: radius.control,
        borderWidth: 1,
        borderColor: accent,
        backgroundColor: color.surfaceRaised,
      }}
    >
      <Icon size={20} strokeWidth={1.5} color={accent} />
      <Text variant="small" style={{ flex: 1 }}>
        {children}
      </Text>
    </View>
  );
}
