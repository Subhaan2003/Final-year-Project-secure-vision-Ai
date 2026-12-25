import { Text as RNText, type TextProps } from "react-native";
import { useTheme } from "@/theme/theme";
import { fontFamily, fontSize } from "@/theme/tokens";

type Variant = "screenTitle" | "sectionTitle" | "body" | "small" | "label" | "mono";
type Tone = "default" | "muted" | "danger" | "accent";

const variants: Record<Variant, { size: number; family: string; lineHeight: number }> = {
  screenTitle: { size: fontSize.screenTitle, family: fontFamily.semibold, lineHeight: 1.25 },
  sectionTitle: { size: fontSize.sectionTitle, family: fontFamily.semibold, lineHeight: 1.25 },
  body: { size: fontSize.body, family: fontFamily.regular, lineHeight: 1.5 },
  small: { size: fontSize.small, family: fontFamily.regular, lineHeight: 1.5 },
  label: { size: fontSize.small, family: fontFamily.medium, lineHeight: 1.5 },
  mono: { size: fontSize.small, family: fontFamily.mono, lineHeight: 1.5 },
};

export interface AppTextProps extends TextProps {
  variant?: Variant;
  tone?: Tone;
}

/** All app text. Scales with the phone's font-size setting (DESIGN.md 10.3). */
export function Text({ variant = "body", tone = "default", style, ...rest }: AppTextProps) {
  const { color } = useTheme();
  const v = variants[variant];
  const toneColor = {
    default: color.text,
    muted: color.textMuted,
    danger: color.danger,
    accent: color.accent,
  }[tone];
  return (
    <RNText
      {...rest}
      accessibilityRole={variant === "screenTitle" ? "header" : rest.accessibilityRole}
      style={[
        {
          color: toneColor,
          fontFamily: v.family,
          fontSize: v.size,
          lineHeight: Math.round(v.size * v.lineHeight),
          fontVariant: variant === "mono" ? ["tabular-nums"] : undefined,
        },
        style,
      ]}
    />
  );
}
