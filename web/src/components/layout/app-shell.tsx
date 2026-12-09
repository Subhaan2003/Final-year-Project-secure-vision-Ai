"use client";

import {
  ChevronDown,
  House,
  KeyRound,
  LogOut,
  Menu,
  MonitorPlay,
  ScrollText,
  Settings,
  ShieldCheck,
  TriangleAlert,
  UserRound,
  Users,
  Video,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Role } from "@/lib/api/types";
import { homePathFor, useAuth } from "@/lib/auth/auth-context";
import { config } from "@/lib/config";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const navByRole: Record<Role, NavItem[]> = {
  Administrator: [
    { href: "/admin/homeowners", label: "Homeowners", icon: Users },
    { href: "/admin/settings", label: "Platform settings", icon: Settings },
    { href: "/admin/audit-log", label: "Audit log", icon: ScrollText },
  ],
  Homeowner: [
    { href: "/homeowner/live", label: "Live monitoring", icon: MonitorPlay },
    { href: "/homeowner/cameras", label: "Cameras", icon: Video },
    { href: "/homeowner/properties", label: "Properties", icon: House },
  ],
};

export const accountNav: NavItem[] = [
  { href: "/account/profile", label: "Profile", icon: UserRound },
  { href: "/account/password", label: "Password", icon: KeyRound },
  { href: "/account/security", label: "Two-factor", icon: ShieldCheck },
];

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavLink({ item, pathname, onNavigate }: { item: NavItem; pathname: string; onNavigate?: () => void }) {
  const active = isActive(pathname, item.href);
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={`flex items-center gap-3 rounded-[var(--radius-button)] px-3 py-2 text-sm font-medium ${
        active ? "bg-accent text-accent-ink" : "text-muted hover:bg-raised hover:text-ink"
      }`}
    >
      <item.icon className="size-4 shrink-0" aria-hidden="true" />
      {item.label}
    </Link>
  );
}

function Brand({ role }: { role: Role }) {
  return (
    <Link href={homePathFor(role)} className="flex items-center gap-3 px-2">
      <ShieldCheck className="size-7 shrink-0 text-link" aria-hidden="true" />
      <span className="leading-tight">
        <span className="block text-sm font-semibold tracking-wide text-ink">SECURE VISION AI</span>
        <span className="block text-[11px] tracking-wide text-muted uppercase">Home security</span>
      </span>
    </Link>
  );
}

function SidebarContent({ role, onNavigate }: { role: Role; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { logout } = useAuth();
  return (
    <div className="flex h-full flex-col gap-6 px-4 py-5">
      <Brand role={role} />
      <nav aria-label="Main" className="flex flex-col gap-1">
        <p className="px-3 pb-1 text-[11px] font-medium tracking-wider text-muted uppercase">Workspace</p>
        {navByRole[role].map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} onNavigate={onNavigate} />
        ))}
      </nav>
      <nav aria-label="Account" className="flex flex-col gap-1">
        <p className="px-3 pb-1 text-[11px] font-medium tracking-wider text-muted uppercase">Account</p>
        {accountNav.map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} onNavigate={onNavigate} />
        ))}
      </nav>
      <div className="mt-auto space-y-3">
        <div className="rounded-[var(--radius-card)] border border-line bg-raised p-3 text-xs text-muted">
          <p className="flex items-center gap-2 font-medium text-ink">
            <ShieldCheck className="size-4 text-link" aria-hidden="true" />
            Private by design
          </p>
          <p className="mt-1">Video is processed on the machine in your home, not in the cloud.</p>
        </div>
        <button
          type="button"
          onClick={() => logout()}
          className="flex w-full items-center gap-3 rounded-[var(--radius-button)] px-3 py-2 text-sm font-medium text-muted hover:bg-raised hover:text-ink"
        >
          <LogOut className="size-4" aria-hidden="true" />
          Sign out
        </button>
      </div>
    </div>
  );
}

function UserMenu() {
  const { me, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!me) return null;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-3 rounded-[var(--radius-button)] px-2 py-1.5 text-left hover:bg-raised"
      >
        <span className="text-sm leading-tight">
          <span className="block font-medium text-ink">{me.user.full_name}</span>
          <span className="block text-xs text-muted">{me.user.role}</span>
        </span>
        <ChevronDown className="size-4 text-muted" aria-hidden="true" />
        <span className="sr-only">Open account menu</span>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-40 mt-2 w-56 rounded-[var(--radius-card)] border border-line bg-surface p-1 shadow-[var(--shadow-overlay)]"
        >
          {accountNav.map((item) => (
            <Link
              key={item.href}
              role="menuitem"
              href={item.href}
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 rounded-[var(--radius-button)] px-3 py-2 text-sm text-ink hover:bg-raised"
            >
              <item.icon className="size-4 text-muted" aria-hidden="true" />
              {item.label}
            </Link>
          ))}
          <button
            type="button"
            role="menuitem"
            onClick={() => logout()}
            className="flex w-full items-center gap-2 rounded-[var(--radius-button)] px-3 py-2 text-sm text-ink hover:bg-raised"
          >
            <LogOut className="size-4 text-muted" aria-hidden="true" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/** Mock-mode notice (amber), shown on every signed-in page. */
export function MockBanner() {
  if (config.apiMode !== "mock") return null;
  return (
    <p className="flex items-center justify-center gap-2 border-b border-warning/40 bg-warning/15 px-4 py-1.5 text-center text-xs text-ink">
      <TriangleAlert className="size-3.5 shrink-0 text-warning" aria-hidden="true" />
      Mock API mode: data and results are simulated in this browser.
      <Link href="/dev/mailbox" className="font-medium text-link underline">
        Mock mailbox
      </Link>
    </p>
  );
}

/** Signed-in layout (PID10 structure): sidebar, glass top bar, content. */
export function AppShell({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawerOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  if (!me) return null;
  const { role } = me.user;

  return (
    <div className="flex min-h-full flex-1">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-line bg-surface lg:block">
        <SidebarContent role={role} />
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-canvas/70"
            onClick={() => setDrawerOpen(false)}
          />
          <aside
            aria-label="Menu"
            className="relative h-full w-72 max-w-[85vw] border-r border-line bg-surface shadow-[var(--shadow-overlay)]"
          >
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setDrawerOpen(false)}
              className="absolute top-4 right-3 rounded-[var(--radius-button)] p-1.5 text-muted hover:bg-raised hover:text-ink"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
            <SidebarContent role={role} onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <MockBanner />
        <header className="glass sticky top-0 z-30 flex h-16 items-center gap-3 border-x-0 border-t-0 px-4 lg:px-8">
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setDrawerOpen(true)}
            className="rounded-[var(--radius-button)] p-2 text-muted hover:bg-raised hover:text-ink lg:hidden"
          >
            <Menu className="size-5" aria-hidden="true" />
          </button>
          <p className="flex items-center gap-2 text-sm text-muted">
            {role === "Administrator" ? (
              <>
                <Settings className="size-4" aria-hidden="true" />
                Administrator console
              </>
            ) : (
              <>
                <House className="size-4" aria-hidden="true" />
                {navByRole.Homeowner.find((i) => isActive(pathname, i.href))?.label ?? "My home"}
              </>
            )}
          </p>
          <div className="ml-auto">
            <UserMenu />
          </div>
        </header>
        <main className="w-full max-w-7xl flex-1 px-4 py-8 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
