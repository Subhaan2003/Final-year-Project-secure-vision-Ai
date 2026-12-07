"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { Role } from "@/lib/api/types";
import { homePathFor, useAuth } from "@/lib/auth/auth-context";
import { config } from "@/lib/config";

interface NavItem {
  href: string;
  label: string;
}

export const navByRole: Record<Role, NavItem[]> = {
  Administrator: [
    { href: "/admin/homeowners", label: "Homeowners" },
    { href: "/admin/settings", label: "Platform settings" },
    { href: "/admin/audit-log", label: "Audit log" },
  ],
  Homeowner: [
    { href: "/homeowner/properties", label: "Properties" },
    { href: "/homeowner/cameras", label: "Cameras" },
  ],
};

const accountNav: NavItem[] = [
  { href: "/account/profile", label: "Profile" },
  { href: "/account/password", label: "Password" },
  { href: "/account/security", label: "Two-factor" },
];

function NavLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={`rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap ${
        active ? "bg-brand-50 text-brand-700" : "text-muted hover:bg-canvas hover:text-ink"
      }`}
    >
      {item.label}
    </Link>
  );
}

/** Signed-in layout: header with role navigation, account links and sign-out. */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { me, logout } = useAuth();
  if (!me) return null;
  const { user } = me;

  return (
    <div className="flex min-h-full flex-1 flex-col">
      {config.apiMode === "mock" && (
        <p className="bg-warning-50 px-4 py-1 text-center text-xs text-warning-700">
          Mock API mode: data and results are simulated in this browser.{" "}
          <Link href="/dev/mailbox" className="font-medium underline">
            Mock mailbox
          </Link>
        </p>
      )}
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href={homePathFor(user.role)} className="flex items-center gap-2 font-semibold">
            <span
              aria-hidden="true"
              className="flex size-7 items-center justify-center rounded-md bg-brand-600 text-xs text-white"
            >
              SV
            </span>
            Secure Vision AI
          </Link>
          <nav aria-label="Main" className="flex flex-1 flex-wrap gap-1">
            {navByRole[user.role].map((item) => (
              <NavLink key={item.href} item={item} pathname={pathname} />
            ))}
          </nav>
          <div className="flex items-center gap-3">
            <div className="text-right text-sm leading-tight">
              <p className="font-medium">{user.full_name}</p>
              <p className="text-xs text-muted">{user.role}</p>
            </div>
            <Button variant="secondary" onClick={() => logout()}>
              Sign out
            </Button>
          </div>
        </div>
        <nav aria-label="Account" className="mx-auto flex max-w-6xl gap-1 px-4 pb-2">
          {accountNav.map((item) => (
            <NavLink key={item.href} item={item} pathname={pathname} />
          ))}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
