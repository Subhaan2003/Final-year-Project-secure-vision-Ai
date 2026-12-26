import { ActivityIndicator, View } from "react-native";
import { useTheme } from "@/theme/theme";

export function LoadingScreen() {
  const { color } = useTheme();
  return (
    <View
      accessibilityLabel="Loading"
      style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: color.bg }}
    >
      <ActivityIndicator color={color.text} />
    </View>
  );
}
