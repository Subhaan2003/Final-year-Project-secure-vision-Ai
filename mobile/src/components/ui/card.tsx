import type { ReactNode } from "react";
import { View } from "react-native";
import { useTheme } from "@/theme/theme";
import { radius, space } from "@/theme/tokens";

/** DESIGN.md 5: 12px radius, surface colour and a thin border (no shadow in dark mode). */
export function Card({ children }: { children: ReactNode }) {
  const { color } = useTheme();
  return (
    <View
      style={{
        backgroundColor: color.surface,
        borderColor: color.border,
        borderWidth: 1,
        borderRadius: radius.card,
        padding: space.lg,
        gap: space.md,
      }}
    >
      {children}
    </View>
  );
}
