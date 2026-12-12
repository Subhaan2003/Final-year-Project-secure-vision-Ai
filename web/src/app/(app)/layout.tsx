import { Suspense, type ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { RequireAuth } from "@/components/layout/guards";
import { LoadingState } from "@/components/ui/spinner";

/**
 * Signed-in pages depend on the user's session, which only exists in the
 * browser (access token in memory, refresh cookie). They cannot be rendered
 * on the server, so this segment may wait on navigation instead of being
 * validated as "instant" by Next.js.
 */
export const instant = false;

/**
 * Every signed-in page (both roles) uses this layout. The shell reads the URL
 * (usePathname), so it sits inside <Suspense> as Next.js requires.
 */
export default function SignedInLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<LoadingState />}>
      <RequireAuth>
        <AppShell>{children}</AppShell>
      </RequireAuth>
    </Suspense>
  );
}
