import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useColorScheme } from "react-native";
import { colors, type ColorScheme, type ColorTokens } from "./tokens";

/** DESIGN.md 10.2: Light, Dark or System (default), remembered on the device. */
export type ThemeMode = "light" | "dark" | "system";

export const THEME_STORAGE_KEY = "sv.theme";

export interface Theme {
  scheme: ColorScheme;
  color: ColorTokens;
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<Theme | null>(null);

function isMode(value: unknown): value is ThemeMode {
  return value === "light" || value === "dark" || value === "system";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>("system");

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(THEME_STORAGE_KEY)
      .then((saved) => {
        if (active && isMode(saved)) setModeState(saved);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const value = useMemo<Theme>(() => {
    const scheme: ColorScheme = mode === "system" ? (system === "dark" ? "dark" : "light") : mode;
    return {
      scheme,
      color: colors[scheme],
      mode,
      setMode: (next) => {
        setModeState(next);
        AsyncStorage.setItem(THEME_STORAGE_KEY, next).catch(() => undefined);
      },
    };
  }, [mode, system]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/**
 * DESIGN.md 5 "Auth pages": sign-in screens always use the dark tokens, in both
 * themes. Wrap them in this so shared components need no changes.
 */
export function ForceDarkTheme({ children }: { children: ReactNode }) {
  const parent = useTheme();
  const value = useMemo<Theme>(() => ({ ...parent, scheme: "dark", color: colors.dark }), [parent]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error("useTheme must be used inside ThemeProvider");
  return theme;
}
