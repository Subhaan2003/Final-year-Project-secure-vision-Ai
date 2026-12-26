import { RoleGate } from "@/components/role-gate";
import { LiveGrid } from "@/features/live/live-grid";

export default function LiveScreen() {
  return (
    <RoleGate role="Homeowner">
      <LiveGrid />
    </RoleGate>
  );
}
