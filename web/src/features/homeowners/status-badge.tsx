import { StatusBadge } from "@/components/ui/status-badge";
import type { Homeowner } from "@/lib/api/types";

export function HomeownerStatusBadges({ homeowner }: { homeowner: Homeowner }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {homeowner.status === "active" && <StatusBadge kind="active" />}
      {homeowner.status === "invited" && <StatusBadge kind="invited" />}
      {homeowner.status === "deactivated" && <StatusBadge kind="deactivated" />}
      {homeowner.locked_until && <StatusBadge kind="locked" />}
      {homeowner.totp_enabled && <StatusBadge kind="twoFactor" />}
    </span>
  );
}
