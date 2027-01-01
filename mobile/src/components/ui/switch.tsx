import { Switch as RNSwitch, View } from "react-native";
import { useTheme } from "@/theme/theme";
import { space } from "@/theme/tokens";
import { Text } from "./text";

interface SwitchRowProps {
  label: string;
  description?: string;
  /** Shown under the description, e.g. why the switch is disabled. */
  hint?: string;
  value: boolean;
  disabled?: boolean;
  onValueChange: (value: boolean) => void;
}

/** A labelled on/off switch, like the web Switch: label, description, optional hint. */
export function SwitchRow({ label, description, hint, value, disabled = false, onValueChange }: SwitchRowProps) {
  const { color } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.sm }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="label" style={{ fontSize: 15 }}>
          {label}
        </Text>
        {description ? (
          <Text variant="small" tone="muted">
            {description}
          </Text>
        ) : null}
        {hint ? (
          <Text variant="small" tone="danger">
            {hint}
          </Text>
        ) : null}
      </View>
      <RNSwitch
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityState={{ disabled, checked: value }}
        value={value}
        disabled={disabled}
        onValueChange={onValueChange}
        trackColor={{ false: color.borderStrong, true: color.accent }}
        thumbColor={color.surface}
        ios_backgroundColor={color.borderStrong}
        style={{ opacity: disabled ? 0.5 : 1 }}
      />
    </View>
  );
}
