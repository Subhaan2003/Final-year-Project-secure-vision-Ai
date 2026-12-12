import { AuthShell } from "@/components/layout/auth-shell";
import { LOGIN_BACKGROUND, loginBackgroundExists } from "@/lib/login-background";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return <AuthShell loginBackground={loginBackgroundExists() ? LOGIN_BACKGROUND : null}>{children}</AuthShell>;
}
