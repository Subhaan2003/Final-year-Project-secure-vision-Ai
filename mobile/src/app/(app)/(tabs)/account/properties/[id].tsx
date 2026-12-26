import { useLocalSearchParams } from "expo-router";
import { PropertyDetail } from "@/features/properties/properties-screens";

export default function PropertyDetailScreen() {
  const { id, added } = useLocalSearchParams<{ id: string; added?: string }>();
  return <PropertyDetail key={id} id={id} added={added === "1"} />;
}
