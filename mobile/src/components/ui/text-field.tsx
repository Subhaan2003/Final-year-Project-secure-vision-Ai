import { forwardRef, useState, type ComponentRef } from "react";
import { Pressable, TextInput, View, type TextInputProps } from "react-native";
import { useTheme } from "@/theme/theme";
import { fontFamily, fontSize, radius, size, space } from "@/theme/tokens";
import { Text } from "./text";

export interface TextFieldProps extends TextInputProps {
  label: string;
  error?: string;
  /** Help text under the input, e.g. why it cannot be changed. */
  hint?: string;
  /** Adds a Show/Hide button and hides the text by default. */
  password?: boolean;
}

/** DESIGN.md 10.6 forms: label above, 48px input, error text below. */
export const TextField = forwardRef<ComponentRef<typeof TextInput>, TextFieldProps>(function TextField(
  { label, error, hint, password = false, style, ...rest },
  ref,
) {
  const { color } = useTheme();
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="label">{label}</Text>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          minHeight: size.input,
          borderRadius: radius.control,
          borderWidth: focused ? 2 : 1,
          borderColor: error ? color.danger : focused ? color.focusRing : color.borderInput,
          backgroundColor: rest.editable === false ? color.surfaceSunken : color.surfaceRaised,
          paddingHorizontal: focused ? space.md - 1 : space.md,
        }}
      >
        <TextInput
          ref={ref}
          {...rest}
          accessibilityLabel={label}
          accessibilityHint={hint}
          secureTextEntry={password && !shown}
          placeholderTextColor={color.textSubtle}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[
            { flex: 1, color: color.text, fontFamily: fontFamily.regular, fontSize: fontSize.body, paddingVertical: space.md },
            style,
          ]}
        />
        {password && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shown ? "Hide password" : "Show password"}
            onPress={() => setShown((s) => !s)}
            hitSlop={8}
            style={{ minHeight: size.touchTarget, justifyContent: "center", paddingLeft: space.sm }}
          >
            <Text variant="label" tone="accent">
              {shown ? "Hide" : "Show"}
            </Text>
          </Pressable>
        )}
      </View>
      {hint ? (
        <Text variant="small" tone="muted">
          {hint}
        </Text>
      ) : null}
      {error ? (
        <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
});
