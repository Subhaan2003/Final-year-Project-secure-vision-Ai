import { ActivityIndicator, Pressable, View, type PressableProps } from "react-native";
import { useTheme } from "@/theme/theme";
import { fontFamily, fontSize, radius, size, space } from "@/theme/tokens";
import { Text } from "./text";

export interface ButtonProps extends Omit<PressableProps, "children" | "style"> {
  title: string;
  variant?: "primary" | "secondary" | "danger";
  loading?: boolean;
}

/** DESIGN.md 6 / 10.5: one primary action per screen, 48px high, pressed state. */
export function Button({ title, variant = "primary", loading = false, disabled, ...rest }: ButtonProps) {
  const { color } = useTheme();
  const off = disabled || loading;
  const fg = variant === "primary" ? color.onPrimary : variant === "danger" ? color.danger : color.text;
  return (
    <Pressable
      {...rest}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: loading }}
      disabled={off}
      style={({ pressed }) => ({
        minHeight: size.input,
        borderRadius: radius.control,
        paddingHorizontal: space.lg,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: variant === "primary" ? color.primary : color.surface,
        borderWidth: variant === "primary" ? 0 : 1,
        borderColor: variant === "danger" ? color.danger : color.borderStrong,
        opacity: off ? 0.55 : pressed ? 0.8 : 1,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
        {loading && <ActivityIndicator color={fg} />}
        <Text style={{ color: fg, fontFamily: fontFamily.medium, fontSize: fontSize.body }}>{title}</Text>
      </View>
    </Pressable>
  );
}
