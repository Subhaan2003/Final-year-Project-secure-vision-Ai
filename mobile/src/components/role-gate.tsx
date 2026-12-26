import { Redirect } from "expo-router";
import type { ReactNode } from "react";
import type { Role } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { homePathFor } from "@/lib/auth/home";

/**
 * UP-03: screens for one role only. Anyone else is sent to their own start screen
 * (the API also refuses the other role on every endpoint).
 */
export function RoleGate({ role, children }: { role: Role; children: ReactNode }) {
  const { me } = useAuth();
  if (!me) return null;
  if (me.user.role !== role) return <Redirect href={homePathFor(me.user.role)} />;
  return children;
}
