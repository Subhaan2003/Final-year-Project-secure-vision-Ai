"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { LoadingState } from "@/components/ui/spinner";
import { useAuth } from "@/lib/auth/auth-context";

/** Root page: sends signed-out visitors to /login, shows the session otherwise. */
export function SessionHome() {
  const router = useRouter();
  const { status, me, logout } = useAuth();

  useEffect(() => {
    if (status === "signedOut") router.replace("/login");
  }, [status, router]);

  if (status !== "signedIn" || !me) return <LoadingState />;
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">Welcome, {me.user.full_name}</h1>
      <p className="text-sm text-muted">
        Signed in as {me.user.email} ({me.user.role}).
      </p>
      <div>
        <Button variant="secondary" onClick={() => logout()}>
          Sign out
        </Button>
      </div>
    </main>
  );
}
