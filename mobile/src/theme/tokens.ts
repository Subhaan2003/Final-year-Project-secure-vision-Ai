/**
 * Design tokens from docs/design/DESIGN.md (sections 2, 5 and 10).
 * Screens never type hex colours: they read `theme.color.*` through useTheme().
 *
 * DESIGN.md 10.1 asks for one token file shared with the web app
 * (packages/design-tokens). Until the web team agrees on that change, the values
 * live here and __tests__/tokens.test.ts checks them against DESIGN.md.
 */

export interface ColorTokens {
  bg: string;
  surface: string;
  surfaceRaised: string;
  surfaceSunken: string;
  border: string;
  borderInput: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  primary: string;
  primaryHover: string;
  onPrimary: string;
  accent: string;
  focusRing: string;
  onVideo: string;
  videoScrim: string;
  success: string;
  warning: string;
  danger: string;
  neutral: string;
}

export type ColorScheme = "light" | "dark";

export const colors: Record<ColorScheme, ColorTokens> = {
  light: {
    bg: "#F4F5F7",
    surface: "#FFFFFF",
    surfaceRaised: "#F9FAFB",
    surfaceSunken: "#ECEEF1",
    border: "#E3E6EA",
    borderInput: "#8A929C",
    borderStrong: "#CDD2D8",
    text: "#111418",
    textMuted: "#5E6670",
    textSubtle: "#8A929C",
    primary: "#111418",
    primaryHover: "#2A2F36",
    onPrimary: "#FFFFFF",
    accent: "#0F766E",
    focusRing: "#0F766E",
    onVideo: "#FFFFFF",
    videoScrim: "rgba(0,0,0,0.55)",
    success: "#15803D",
    warning: "#B45309",
    danger: "#B91C1C",
    neutral: "#6B7280",
  },
  dark: {
    bg: "#0B0C0E",
    surface: "#141518",
    surfaceRaised: "#1C1D21",
    surfaceSunken: "#08090A",
    border: "#26282D",
    borderInput: "#6E747C",
    borderStrong: "#383B42",
    text: "#EDEEF0",
    textMuted: "#9BA1A9",
    textSubtle: "#6E747C",
    primary: "#EDEEF0",
    primaryHover: "#FFFFFF",
    onPrimary: "#0B0C0E",
    accent: "#2DD4BF",
    focusRing: "#2DD4BF",
    onVideo: "#FFFFFF",
    videoScrim: "rgba(0,0,0,0.55)",
    success: "#4ADE80",
    warning: "#FBBF24",
    danger: "#F87171",
    neutral: "#9CA3AF",
  },
};

/** DESIGN.md 10.3 mobile type scale (never smaller than 12). */
export const fontSize = {
  screenTitle: 22,
  sectionTitle: 17,
  body: 15,
  small: 13,
  min: 12,
} as const;

export const fontFamily = {
  regular: "Geist_400Regular",
  medium: "Geist_500Medium",
  semibold: "Geist_600SemiBold",
  mono: "GeistMono_400Regular",
} as const;

/** DESIGN.md 5: spacing scale; 10.4: 16px screen padding, 12px between cards. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** DESIGN.md 5: 12 cards/video, 8 inputs/buttons, pill for badges. */
export const radius = { card: 12, control: 8, pill: 999 } as const;

/** DESIGN.md 10.5 / 10.6: touch target and input height. */
export const size = { touchTarget: 44, input: 48, icon: 22, tabIcon: 24 } as const;
