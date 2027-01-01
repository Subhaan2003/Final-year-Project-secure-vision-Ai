import type { Role } from "@/lib/api/types";

/** Where each role starts after sign-in (as the web's homePathFor). */
export function homePathFor(role: Role | undefined): "/homeowners" | "/cameras" {
  return role === "Administrator" ? "/homeowners" : "/cameras";
}
