"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { LoadingState } from "@/components/ui/spinner";
import type { Role } from "@/lib/api/types";
import { homePathFor, useAuth } from "@/lib/auth/auth-context";

/** Shows children only to signed-in users; others go to /login?next=… */
export function RequireAuth({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { status, signOutReason } = useAuth();

  useEffect(() => {
    if (status !== "signedOut") return;
    // After a manual sign-out, do not send the user back to the same page.
    router.replace(
      signOutReason === "manual" ? "/login" : `/login?next=${encodeURIComponent(pathname)}`,
    );
  }, [status, signOutReason, pathname, router]);

  if (status !== "signedIn") return <LoadingState />;
  return <>{children}</>;
}

/**
 * UP-03: shows children only to the given role. This only shapes the UI;
 * the API enforces the same role on every endpoint.
 */
export function RoleGuard({ role, children }: { role: Role; children: ReactNode }) {
  const { me } = useAuth();
  if (!me) return <LoadingState />;
  if (me.user.role !== role) {
    return (
      <Card className="mx-auto max-w-lg text-center">
        <h1 className="text-xl font-semibold">You do not have access to this page</h1>
        <p className="mt-2 text-sm text-text-muted">This area is for {role}s only.</p>
        <Link
          href={homePathFor(me.user.role)}
          className="mt-4 inline-block text-sm font-medium text-accent hover:underline"
        >
          Go to your home page
        </Link>
      </Card>
    );
  }
  return <>{children}</>;
}

/** Root page: send each user to the right place. */
export function RoleRedirect() {
  const router = useRouter();
  const { status, me } = useAuth();
  useEffect(() => {
    if (status === "signedOut") router.replace("/login");
    if (status === "signedIn" && me) router.replace(homePathFor(me.user.role));
  }, [status, me, router]);
  return <LoadingState />;
}
