import { useTheme } from "@/theme/theme";
import { fontFamily } from "@/theme/tokens";

/** Header style for stacks inside a tab (back button in the header, DESIGN.md 10.4). */
export function useStackOptions() {
  const { color } = useTheme();
  return {
    contentStyle: { backgroundColor: color.bg },
    headerStyle: { backgroundColor: color.surface },
    headerTintColor: color.text,
    headerTitleStyle: { fontFamily: fontFamily.semibold },
    headerShadowVisible: false,
    headerBackButtonDisplayMode: "minimal" as const,
  };
}
