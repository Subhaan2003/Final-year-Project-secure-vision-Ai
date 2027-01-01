import { useLocalSearchParams } from "expo-router";
import { RoleGate } from "@/components/role-gate";
import { PropertyDetail } from "@/features/properties/properties-screens";

export default function PropertyDetailScreen() {
  const { id, added } = useLocalSearchParams<{ id: string; added?: string }>();
  return (
    <RoleGate role="Homeowner">
      <PropertyDetail key={id} id={id} added={added === "1"} />
    </RoleGate>
  );
}
