import { Tabs } from "expo-router/js-tabs";
import { CircleUserRound, MonitorPlay, Video } from "lucide-react-native";
import { useTheme } from "@/theme/theme";
import { fontFamily, size } from "@/theme/tokens";

/**
 * Bottom tab bar (DESIGN.md 10.4): icons plus short labels. More tabs (Alerts) come
 * with their stories.
 */
export default function TabsLayout() {
  const { color } = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: color.bg },
        tabBarActiveTintColor: color.accent,
        tabBarInactiveTintColor: color.textMuted,
        tabBarStyle: { backgroundColor: color.surface, borderTopColor: color.border },
        tabBarLabelStyle: { fontFamily: fontFamily.medium, fontSize: 12 },
      }}
    >
      <Tabs.Screen
        name="cameras"
        options={{
          title: "Cameras",
          tabBarIcon: ({ color: tint }) => <Video size={size.tabIcon} strokeWidth={1.5} color={tint} />,
        }}
      />
      <Tabs.Screen
        name="live"
        options={{
          title: "Live",
          tabBarIcon: ({ color: tint }) => <MonitorPlay size={size.tabIcon} strokeWidth={1.5} color={tint} />,
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: "Account",
          tabBarIcon: ({ color: tint }) => <CircleUserRound size={size.tabIcon} strokeWidth={1.5} color={tint} />,
        }}
      />
    </Tabs>
  );
}
