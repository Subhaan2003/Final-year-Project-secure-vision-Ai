import { Redirect } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { CircleUserRound, Video } from "lucide-react-native";
import { LoadingScreen } from "@/components/ui/loading";
import { AdministratorNotice } from "@/features/auth/administrator-notice";
import { useAuth } from "@/lib/auth/auth-context";
import { useTheme } from "@/theme/theme";
import { fontFamily, size } from "@/theme/tokens";

/**
 * Screens after sign-in, for Homeowners only (UP-03). Signed-out users go to the
 * sign-in screen; Administrators are told to use the web app. The API enforces the
 * same roles on every endpoint.
 *
 * Bottom tab bar (DESIGN.md 10.4): icons plus short labels. More tabs (Live, Alerts)
 * come with their stories.
 */
export default function AppLayout() {
  const { status, me } = useAuth();
  const { color } = useTheme();
  if (status === "loading") return <LoadingScreen />;
  if (status === "signedOut") return <Redirect href="/login" />;
  if (me?.user.role === "Administrator") return <AdministratorNotice />;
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
        name="account"
        options={{
          title: "Account",
          tabBarIcon: ({ color: tint }) => <CircleUserRound size={size.tabIcon} strokeWidth={1.5} color={tint} />,
        }}
      />
    </Tabs>
  );
}
