import { Badge } from "@/components/ui/card";
import type { Homeowner } from "@/lib/api/types";

export function HomeownerStatusBadges({ homeowner }: { homeowner: Homeowner }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {homeowner.status === "active" && <Badge tone="success">Active</Badge>}
      {homeowner.status === "invited" && <Badge tone="warning">Invited</Badge>}
      {homeowner.status === "deactivated" && <Badge tone="neutral">Deactivated</Badge>}
      {homeowner.locked_until && <Badge tone="danger">Locked</Badge>}
      {homeowner.totp_enabled && <Badge tone="info">2FA</Badge>}
    </span>
  );
}
