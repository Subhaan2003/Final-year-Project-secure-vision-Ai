import { Tabs } from "expo-router/js-tabs";
import { CircleUserRound, MonitorPlay, ScrollText, Settings, Users, Video, type LucideIcon } from "lucide-react-native";
import type { ColorValue } from "react-native";
import { useAuth } from "@/lib/auth/auth-context";
import { useTheme } from "@/theme/theme";
import { fontFamily, size } from "@/theme/tokens";

const icon = (Icon: LucideIcon) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Icon size={size.tabIcon} strokeWidth={1.5} color={color as string} />;
  };

/**
 * Bottom tab bar (DESIGN.md 10.4): icons plus short labels. Each role sees the same
 * main menu as on the web (UP-03): Homeowners get Cameras and Live, Administrators get
 * Homeowners, Settings and Audit log. Both have Account. Tabs of the other role are
 * hidden, and their screens send the user back to their own start screen.
 */
export default function TabsLayout() {
  const { color } = useTheme();
  const { me } = useAuth();
  const admin = me?.user.role === "Administrator";
  const forHomeowner = admin ? null : undefined;
  const forAdmin = admin ? undefined : null;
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
      <Tabs.Screen name="cameras" options={{ title: "Cameras", href: forHomeowner, tabBarIcon: icon(Video) }} />
      <Tabs.Screen name="live" options={{ title: "Live", href: forHomeowner, tabBarIcon: icon(MonitorPlay) }} />
      <Tabs.Screen name="homeowners" options={{ title: "Homeowners", href: forAdmin, tabBarIcon: icon(Users) }} />
      <Tabs.Screen name="settings" options={{ title: "Settings", href: forAdmin, tabBarIcon: icon(Settings) }} />
      <Tabs.Screen name="audit-log" options={{ title: "Audit log", href: forAdmin, tabBarIcon: icon(ScrollText) }} />
      <Tabs.Screen name="account" options={{ title: "Account", tabBarIcon: icon(CircleUserRound) }} />
    </Tabs>
  );
}
