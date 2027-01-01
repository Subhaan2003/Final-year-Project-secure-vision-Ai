import { QueryClientProvider } from "@tanstack/react-query";
import { renderRouter } from "expo-router/testing-library";
import type { ReactNode } from "react";
import AppLayout from "@/app/(app)/_layout";
import AuditLog from "@/app/(app)/(tabs)/audit-log";
import HomeownerDetail from "@/app/(app)/(tabs)/homeowners/[id]";
import HomeownersLayout from "@/app/(app)/(tabs)/homeowners/_layout";
import Homeowners from "@/app/(app)/(tabs)/homeowners/index";
import NewHomeowner from "@/app/(app)/(tabs)/homeowners/new";
import Settings from "@/app/(app)/(tabs)/settings";
import TabsLayout from "@/app/(app)/(tabs)/_layout";
import Live from "@/app/(app)/(tabs)/live";
import Watch from "@/app/(app)/watch/[id]";
import AccountLayout from "@/app/(app)/(tabs)/account/_layout";
import Account from "@/app/(app)/(tabs)/account/index";
import ChangePassword from "@/app/(app)/(tabs)/account/password";
import EditProfile from "@/app/(app)/(tabs)/account/profile";
import TwoFactorSettings from "@/app/(app)/(tabs)/account/security";
import AiSettings from "@/app/(app)/(tabs)/account/ai-settings";
import Zones from "@/app/(app)/(tabs)/account/zones";
import PropertyDetail from "@/app/(app)/(tabs)/account/properties/[id]";
import Properties from "@/app/(app)/(tabs)/account/properties/index";
import NewProperty from "@/app/(app)/(tabs)/account/properties/new";
import CameraDetail from "@/app/(app)/(tabs)/cameras/[id]";
import CamerasLayout from "@/app/(app)/(tabs)/cameras/_layout";
import Cameras from "@/app/(app)/(tabs)/cameras/index";
import NewCamera from "@/app/(app)/(tabs)/cameras/new";
import AuthLayout from "@/app/(auth)/_layout";
import ForgotPassword from "@/app/(auth)/forgot-password";
import Locked from "@/app/(auth)/locked";
import Login from "@/app/(auth)/login";
import TwoFactor from "@/app/(auth)/two-factor";
import Index from "@/app/index";
import { session } from "@/lib/api";
import { AuthProvider } from "@/lib/auth/auth-context";
import { queryClient } from "@/lib/query";
import { clock, resetMockDb } from "@/mocks/server";
import { ThemeProvider } from "@/theme/theme";

/** The real screens, as Expo Router would find them in src/app. */
export const routes = {
  index: Index,
  "(auth)/_layout": AuthLayout,
  "(auth)/login": Login,
  "(auth)/two-factor": TwoFactor,
  "(auth)/locked": Locked,
  "(auth)/forgot-password": ForgotPassword,
  "(app)/_layout": AppLayout,
  "(app)/(tabs)/_layout": TabsLayout,
  "(app)/(tabs)/live": Live,
  "(app)/(tabs)/homeowners/_layout": HomeownersLayout,
  "(app)/(tabs)/homeowners/index": Homeowners,
  "(app)/(tabs)/homeowners/new": NewHomeowner,
  "(app)/(tabs)/homeowners/[id]": HomeownerDetail,
  "(app)/(tabs)/settings": Settings,
  "(app)/(tabs)/audit-log": AuditLog,
  "(app)/watch/[id]": Watch,
  "(app)/(tabs)/cameras/_layout": CamerasLayout,
  "(app)/(tabs)/cameras/index": Cameras,
  "(app)/(tabs)/cameras/new": NewCamera,
  "(app)/(tabs)/cameras/[id]": CameraDetail,
  "(app)/(tabs)/account/_layout": AccountLayout,
  "(app)/(tabs)/account/index": Account,
  "(app)/(tabs)/account/profile": EditProfile,
  "(app)/(tabs)/account/password": ChangePassword,
  "(app)/(tabs)/account/security": TwoFactorSettings,
  "(app)/(tabs)/account/properties/index": Properties,
  "(app)/(tabs)/account/properties/new": NewProperty,
  "(app)/(tabs)/account/properties/[id]": PropertyDetail,
  "(app)/(tabs)/account/zones": Zones,
  "(app)/(tabs)/account/ai-settings": AiSettings,
};

function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>{children}</AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

/** Starts the app at `url` with the mock API and the app's providers. */
export function renderApp(url = "/", extraRoutes: Record<string, () => ReactNode> = {}) {
  return renderRouter({ ...routes, ...extraRoutes }, { initialUrl: url, wrapper: Providers });
}

/** Fresh demo data, no saved session and the real clock. */
export function resetApp(): void {
  resetMockDb();
  queryClient.clear();
  clock.now = () => Date.now();
  session.setAccessToken(null);
  const secure = jest.requireMock("expo-secure-store") as { __store: Map<string, string> };
  secure.__store.clear();
}

export function savedToken(): string | undefined {
  const secure = jest.requireMock("expo-secure-store") as { __store: Map<string, string> };
  return secure.__store.get("sv.access_token");
}
