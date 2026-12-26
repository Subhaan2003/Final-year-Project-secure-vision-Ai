import { RoleGate } from "@/components/role-gate";
import { PropertiesList } from "@/features/properties/properties-screens";

export default function PropertiesScreen() {
  return (
    <RoleGate role="Homeowner">
      <PropertiesList />
    </RoleGate>
  );
}
