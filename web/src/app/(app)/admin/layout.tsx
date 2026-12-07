import type { ReactNode } from "react";
import { RoleGuard } from "@/components/layout/guards";

export default function AdministratorLayout({ children }: { children: ReactNode }) {
  return <RoleGuard role="Administrator">{children}</RoleGuard>;
}
