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

/**
 * The one status badge used everywhere (design system rule). Status is shown
 * by icon + text + colour, never colour alone. Text stays in AA ink colour.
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

const styles: Record<StatusKind, { label: string; Icon: LucideIcon; box: string; icon: string; spin?: boolean }> = {
  online: { label: "Online", Icon: Circle, box: "border-success/50 bg-success/15", icon: "fill-success text-success" },
  active: { label: "Active", Icon: CircleCheck, box: "border-success/50 bg-success/15", icon: "text-success" },
  offline: { label: "Offline", Icon: Circle, box: "border-offline/70 bg-offline/15", icon: "fill-offline text-offline" },
  untested: { label: "Not tested", Icon: CircleDashed, box: "border-offline/70 bg-offline/15", icon: "text-offline" },
  invited: { label: "Invited", Icon: Mail, box: "border-offline/70 bg-offline/15", icon: "text-muted" },
  error: { label: "Error", Icon: CircleX, box: "border-danger/60 bg-danger/15", icon: "text-danger" },
  privacy: { label: "Privacy mode", Icon: EyeOff, box: "border-warning/60 bg-warning/15", icon: "text-warning" },
  reconnecting: {
    label: "Reconnecting",
    Icon: RefreshCw,
    box: "border-warning/60 bg-warning/15",
    icon: "text-warning",
    spin: true,
  },
  testing: { label: "Testing…", Icon: RefreshCw, box: "border-link/50 bg-accent/15", icon: "text-link", spin: true },
  locked: { label: "Locked", Icon: Lock, box: "border-danger bg-transparent", icon: "text-danger" },
  deactivated: { label: "Deactivated", Icon: Ban, box: "border-danger bg-transparent", icon: "text-danger" },
  twoFactor: { label: "2FA", Icon: ShieldCheck, box: "border-link/50 bg-accent/15", icon: "text-link" },
};

export function StatusBadge({ kind, label }: { kind: StatusKind; label?: string }) {
  const s = styles[kind];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap text-ink ${s.box}`}
    >
      <s.Icon className={`size-3 shrink-0 ${s.icon} ${s.spin ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" />
      {label ?? s.label}
    </span>
  );
}
