import {
  Ban,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleX,
  EyeOff,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import type { CSSProperties } from "react";

/**
 * The one status badge used everywhere (DESIGN.md 2.2): pill, soft tint of
 * the status colour, a dot or icon, and always a word.
 */
export type StatusKind =
  | "online"
  | "offline"
  | "error"
  | "privacy"
  | "reconnecting"
  | "locked"
  | "deactivated"
  | "active"
  | "invited"
  | "twoFactor"
  | "testing"
  | "untested";

export type Tone = "success" | "warning" | "danger" | "neutral" | "accent";

const styles: Record<StatusKind, { label: string; Icon: LucideIcon; tone: Tone; dot?: boolean; spin?: boolean }> = {
  online: { label: "Online", Icon: Circle, tone: "success", dot: true },
  active: { label: "Active", Icon: CircleCheck, tone: "success" },
  offline: { label: "Offline", Icon: Circle, tone: "neutral", dot: true },
  untested: { label: "Not tested", Icon: CircleDashed, tone: "neutral" },
  invited: { label: "Invited", Icon: Mail, tone: "neutral" },
  error: { label: "Error", Icon: CircleX, tone: "danger" },
  privacy: { label: "Privacy mode", Icon: EyeOff, tone: "warning" },
  reconnecting: { label: "Reconnecting", Icon: RefreshCw, tone: "warning", spin: true },
  testing: { label: "Testing…", Icon: RefreshCw, tone: "accent", spin: true },
  locked: { label: "Locked", Icon: Lock, tone: "danger" },
  deactivated: { label: "Deactivated", Icon: Ban, tone: "danger" },
  twoFactor: { label: "2FA", Icon: ShieldCheck, tone: "accent" },
};

export function StatusBadge({ kind, label }: { kind: StatusKind; label?: string }) {
  const s = styles[kind];
  return (
    <span
      className="status-badge hover-lift inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap"
      style={{ "--badge-color": `var(--color-${s.tone})` } as CSSProperties}
    >
      <s.Icon
        className={`size-3 shrink-0 ${s.dot ? "fill-current" : ""} ${s.spin ? "motion-safe:animate-spin" : ""}`}
        aria-hidden="true"
      />
      {label ?? s.label}
    </span>
  );
}

/** Same badge for other statuses (events, incidents, health): tone + icon + word. */
export function ToneBadge({ tone, Icon, label }: { tone: Tone; Icon: LucideIcon; label: string }) {
  return (
    <span
      className="status-badge hover-lift inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap"
      style={{ "--badge-color": `var(--color-${tone})` } as CSSProperties}
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}
