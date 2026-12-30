"use client";

import {
  Archive,
  Bell,
  BrainCircuit,
  ChartColumn,
  ChevronDown,
  Activity,
  House,
  LayoutDashboard,
  ListVideo,
  Pentagon,
  Siren,
  KeyRound,
  LogOut,
  Menu,
  MonitorPlay,
  ScrollText,
  Settings,
  ShieldCheck,
  UserRound,
  Users,
  Video,
  X,
  type LucideIcon,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { unreadCountQuery } from "@/features/preview/queries";
import type { Role } from "@/lib/api/types";
import { homePathFor, useAuth } from "@/lib/auth/auth-context";
import { ThemeSwitch } from "@/lib/theme/theme-switch";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

const NOTIFICATIONS = "/homeowner/notifications";

export const navByRole: Record<Role, NavItem[]> = {
  Administrator: [
    { href: "/admin/homeowners", label: "Homeowners", icon: Users },
    { href: "/admin/settings", label: "Platform settings", icon: Settings },
    { href: "/admin/audit-log", label: "Audit log", icon: ScrollText },
  ],
  Homeowner: [
    { href: "/homeowner/live", label: "Live monitoring", icon: MonitorPlay },
    { href: "/homeowner/events", label: "Events", icon: ListVideo },
    { href: "/homeowner/incidents", label: "Incidents", icon: Siren },
    { href: NOTIFICATIONS, label: "Notifications", icon: Bell },
    { href: "/homeowner/cameras", label: "Cameras", icon: Video },
    { href: "/homeowner/properties", label: "Properties", icon: House },
    { href: "/homeowner/zones", label: "Zones", icon: Pentagon },
    { href: "/homeowner/ai-settings", label: "AI settings", icon: BrainCircuit },
  ],
};

/**
 * Clickable UI prototype (Sprints 3–6, mock data only), grouped under the
 * working menu items. Every page in these groups shows a "Preview" label.
 */
export const previewNavByRole: Record<Role, { heading: string; items: NavItem[] }[]> = {
  Administrator: [
    { heading: "System · preview", items: [{ href: "/admin/system-health", label: "System health", icon: Activity }] },
  ],
  Homeowner: [
    {
      heading: "Security · preview",
      items: [{ href: "/homeowner/dashboard", label: "Dashboard", icon: LayoutDashboard }],
    },
    {
      heading: "Reports · preview",
      items: [
        { href: "/homeowner/analytics", label: "Analytics", icon: ChartColumn },
        { href: "/homeowner/retention", label: "Evidence retention", icon: Archive },
      ],
    },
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

/**
 * Sidebar link. Selected: raised background, text colour and a 3px primary
 * bar on the left (DESIGN.md section 6). `compact` shows the icon only.
 */
/** Between 768px and 1024px the sidebar shows icons only (labels stay for screen readers). */
const RAIL_HIDE = "md:max-lg:sr-only";
const RAIL_CENTER = "md:max-lg:justify-center md:max-lg:px-0";

/** Unread alerts beside "Notifications"; on the icon-only sidebar it sits on the bell. */
function UnreadBadge({ rail }: { rail: boolean }) {
  const { data: unread = 0 } = useQuery(unreadCountQuery);
  if (unread === 0) return null;
  return (
    <span
      className={`ml-auto min-w-5 rounded-full bg-accent px-1.5 text-center font-mono text-[11px] leading-5 font-medium text-bg tabular-nums ${
        rail ? "md:max-lg:absolute md:max-lg:top-0 md:max-lg:right-0 md:max-lg:min-w-4 md:max-lg:px-1 md:max-lg:text-[10px] md:max-lg:leading-4" : ""
      }`}
    >
      <span aria-hidden="true">{unread > 99 ? "99+" : unread}</span>
      <span className="sr-only">, {unread} unread</span>
    </span>
  );
}

function NavLink({
  item,
  pathname,
  rail = false,
  onNavigate,
}: {
  item: NavItem;
  pathname: string;
  rail?: boolean;
  onNavigate?: () => void;
}) {
  const active = isActive(pathname, item.href);
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      title={item.label}
      className={`relative flex items-center gap-3 rounded-[var(--radius-button)] px-3 py-2 text-sm font-medium ${
        rail ? RAIL_CENTER : ""
      } ${active ? "bg-surface-raised text-text" : "text-text-muted hover:bg-surface-raised hover:text-text"}`}
    >
      {active && (
        <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-primary" />
      )}
      <item.icon className="size-5 shrink-0" aria-hidden="true" />
      <span className={rail ? RAIL_HIDE : ""}>{item.label}</span>
      {item.href === NOTIFICATIONS && <UnreadBadge rail={rail} />}
    </Link>
  );
}

function Brand({ role, rail = false }: { role: Role; rail?: boolean }) {
  return (
    <Link href={homePathFor(role)} className={`flex items-center gap-3 px-2 ${rail ? RAIL_CENTER : ""}`}>
      <ShieldCheck className="size-6 shrink-0 text-text" aria-hidden="true" />
      <span className={`leading-tight ${rail ? RAIL_HIDE : ""}`}>
        <span className="block text-sm font-semibold tracking-wide text-text">SECURE VISION AI</span>
        <span className="block text-xs text-text-muted">Home security</span>
      </span>
    </Link>
  );
}

function SidebarContent({ role, rail = false, onNavigate }: { role: Role; rail?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { logout } = useAuth();
  const heading = (text: string) => (
    <p className={`px-3 pb-1 text-xs font-medium tracking-wider text-text-muted uppercase ${rail ? RAIL_HIDE : ""}`}>
      {text}
    </p>
  );
  return (
    <div className={`flex h-full flex-col gap-6 px-4 py-5 ${rail ? "md:max-lg:px-2" : ""}`}>
      <Brand role={role} rail={rail} />
      <div className="-mx-2 flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-2">
        <nav aria-label="Main" className="flex flex-col gap-1">
          {heading("Workspace")}
          {navByRole[role].map((item) => (
            <NavLink key={item.href} item={item} pathname={pathname} rail={rail} onNavigate={onNavigate} />
          ))}
        </nav>
        {/* Clickable prototype of later sprints, kept apart from the working menu. */}
        <nav aria-label="Preview (planned features)" className="-mt-2 flex flex-col gap-4">
          {previewNavByRole[role].map((group) => (
            <div key={group.heading} className={`flex flex-col gap-1 ${rail ? "md:max-lg:border-t md:max-lg:border-border md:max-lg:pt-2" : ""}`}>
              {heading(group.heading)}
              {group.items.map((item) => (
                <NavLink key={item.href} item={item} pathname={pathname} rail={rail} onNavigate={onNavigate} />
              ))}
            </div>
          ))}
        </nav>
        <nav aria-label="Account" className="flex flex-col gap-1">
          {heading("Account")}
          {accountNav.map((item) => (
            <NavLink key={item.href} item={item} pathname={pathname} rail={rail} onNavigate={onNavigate} />
          ))}
        </nav>
      </div>
      <div className="space-y-3">
        <div
          className={`rounded-[var(--radius-button)] border border-border bg-surface-raised p-3 text-xs text-text-muted ${
            rail ? "md:max-lg:hidden" : ""
          }`}
        >
          <p className="flex items-center gap-2 font-medium text-text">
            <ShieldCheck className="size-4" aria-hidden="true" />
            Private by design
          </p>
          <p className="mt-1">Video is processed on the machine in your home, not in the cloud.</p>
        </div>
        <button
          type="button"
          onClick={() => logout()}
          title="Sign out"
          className={`flex w-full items-center gap-3 rounded-[var(--radius-button)] px-3 py-2 text-sm font-medium text-text-muted hover:bg-surface-raised hover:text-text ${
            rail ? RAIL_CENTER : ""
          }`}
        >
          <LogOut className="size-5" aria-hidden="true" />
          <span className={rail ? RAIL_HIDE : ""}>Sign out</span>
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
        className="flex items-center gap-3 rounded-[var(--radius-button)] px-2 py-1.5 text-left hover:bg-surface-raised"
      >
        <span className="hidden text-sm leading-tight sm:block">
          <span className="block font-medium text-text">{me.user.full_name}</span>
          <span className="block text-xs text-text-muted">{me.user.role}</span>
        </span>
        <UserRound className="size-5 text-text-muted sm:hidden" aria-hidden="true" />
        <ChevronDown className="size-4 text-text-muted" aria-hidden="true" />
        <span className="sr-only">Open account menu</span>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-40 mt-2 w-56 rounded-[var(--radius-button)] border border-border bg-surface p-1 shadow-[var(--shadow-card)]"
        >
          {accountNav.map((item) => (
            <Link
              key={item.href}
              role="menuitem"
              href={item.href}
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 rounded-[var(--radius-button)] px-3 py-2 text-sm text-text hover:bg-surface-raised"
            >
              <item.icon className="size-4 text-text-muted" aria-hidden="true" />
              {item.label}
            </Link>
          ))}
          <button
            type="button"
            role="menuitem"
            onClick={() => logout()}
            className="flex w-full items-center gap-2 rounded-[var(--radius-button)] px-3 py-2 text-sm text-text hover:bg-surface-raised"
          >
            <LogOut className="size-4 text-text-muted" aria-hidden="true" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/** Signed-in layout: sidebar, glass top bar, content. */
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
      {/* One sidebar: full from 1024px, icons only from 768px (DESIGN.md 7.6), drawer below. */}
      <aside className="sticky top-0 hidden h-screen w-16 shrink-0 border-r border-border bg-surface md:block lg:w-64">
        <SidebarContent role={role} rail />
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-bg/80"
            onClick={() => setDrawerOpen(false)}
          />
          <aside aria-label="Menu" className="relative h-full w-72 max-w-[85vw] border-r border-border bg-surface">
            <button
              type="button"
              aria-label="Close menu"
              title="Close menu"
              onClick={() => setDrawerOpen(false)}
              className="absolute top-4 right-3 rounded-[var(--radius-button)] p-1.5 text-text-muted hover:bg-surface-raised hover:text-text"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
            <SidebarContent role={role} onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass sticky top-0 z-30 flex h-16 items-center gap-3 border-x-0 border-t-0 px-4 lg:px-8">
          <button
            type="button"
            aria-label="Open menu"
            title="Open menu"
            onClick={() => setDrawerOpen(true)}
            className="rounded-[var(--radius-button)] p-2 text-text-muted hover:bg-surface-raised hover:text-text md:hidden"
          >
            <Menu className="size-5" aria-hidden="true" />
          </button>
          <p className="flex min-w-0 items-center gap-2 truncate text-sm text-text-muted">
            {role === "Administrator" ? (
              <>
                <Settings className="size-[18px] shrink-0" aria-hidden="true" />
                Administrator console
              </>
            ) : (
              <>
                <House className="size-[18px] shrink-0" aria-hidden="true" />
                {[...navByRole.Homeowner, ...previewNavByRole.Homeowner.flatMap((g) => g.items)].find((i) =>
                  isActive(pathname, i.href),
                )?.label ?? "My home"}
              </>
            )}
          </p>
          <div className="ml-auto flex items-center gap-3">
            <ThemeSwitch />
            <UserMenu />
          </div>
        </header>
        <main className="w-full max-w-7xl flex-1 px-4 py-8 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
