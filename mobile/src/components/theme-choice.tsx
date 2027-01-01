import { Pressable, View } from "react-native";
import { Text } from "@/components/ui/text";
import { useTheme, type ThemeMode } from "@/theme/theme";
import { radius, size, space } from "@/theme/tokens";

const options: { mode: ThemeMode; label: string }[] = [
  { mode: "light", label: "Light" },
  { mode: "dark", label: "Dark" },
  { mode: "system", label: "System" },
];

/** DESIGN.md 10.2: Light, Dark or System, as pill tabs (active pill uses the primary colour). */
export function ThemeChoice() {
  const { mode, setMode, color } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Theme" style={{ flexDirection: "row", gap: space.sm }}>
      {options.map((option) => {
        const active = option.mode === mode;
        return (
          <Pressable
            key={option.mode}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            onPress={() => setMode(option.mode)}
            style={({ pressed }) => ({
              flex: 1,
              minHeight: size.touchTarget,
              borderRadius: radius.pill,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: active ? color.primary : color.surfaceRaised,
              borderWidth: 1,
              borderColor: active ? color.primary : color.border,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Text variant="label" style={{ color: active ? color.onPrimary : color.text }}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
