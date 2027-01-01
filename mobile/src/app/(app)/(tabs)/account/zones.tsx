import { RoleGate } from "@/components/role-gate";
import { ZonesScreen } from "@/features/preview/zones";

/** PREVIEW (Sprint 3): zones and boundary lines on a camera snapshot, as on the web. */
export default function Zones() {
  return (
    <RoleGate role="Homeowner">
      <ZonesScreen />
    </RoleGate>
  );
}
