import { RoleGate } from "@/components/role-gate";
import { NewProperty } from "@/features/properties/properties-screens";

export default function NewPropertyScreen() {
  return (
    <RoleGate role="Homeowner">
      <NewProperty />
    </RoleGate>
  );
}
