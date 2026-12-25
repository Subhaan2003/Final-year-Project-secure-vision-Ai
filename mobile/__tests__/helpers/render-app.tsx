import { QueryClientProvider } from "@tanstack/react-query";
import { renderRouter } from "expo-router/testing-library";
import type { ReactNode } from "react";
import AppLayout from "@/app/(app)/_layout";
import AccountLayout from "@/app/(app)/account/_layout";
import Account from "@/app/(app)/account/index";
import ChangePassword from "@/app/(app)/account/password";
import EditProfile from "@/app/(app)/account/profile";
import CameraDetail from "@/app/(app)/cameras/[id]";
import CamerasLayout from "@/app/(app)/cameras/_layout";
import Cameras from "@/app/(app)/cameras/index";
import AuthLayout from "@/app/(auth)/_layout";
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
  "(app)/_layout": AppLayout,
  "(app)/cameras/_layout": CamerasLayout,
  "(app)/cameras/index": Cameras,
  "(app)/cameras/[id]": CameraDetail,
  "(app)/account/_layout": AccountLayout,
  "(app)/account/index": Account,
  "(app)/account/profile": EditProfile,
  "(app)/account/password": ChangePassword,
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
