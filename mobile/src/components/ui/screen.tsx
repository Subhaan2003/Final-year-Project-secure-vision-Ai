import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView } from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";
import { useTheme } from "@/theme/theme";
import { space } from "@/theme/tokens";

/** Safe-area screen with 16px side padding (DESIGN.md 10.4) that scrolls above the keyboard. */
export function Screen({
  children,
  centered = false,
  edges,
}: {
  children: ReactNode;
  centered?: boolean;
  /** Leave out "bottom" above the tab bar, which keeps clear of the home indicator itself. */
  edges?: Edge[];
}) {
  const { color } = useTheme();
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: color.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            padding: space.lg,
            gap: space.lg,
            justifyContent: centered ? "center" : "flex-start",
          }}
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
