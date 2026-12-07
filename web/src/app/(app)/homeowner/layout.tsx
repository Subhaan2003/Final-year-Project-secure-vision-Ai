import type { ReactNode } from "react";
import { RoleGuard } from "@/components/layout/guards";

export default function HomeownerLayout({ children }: { children: ReactNode }) {
  return <RoleGuard role="Homeowner">{children}</RoleGuard>;
}
