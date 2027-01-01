import { useLocalSearchParams } from "expo-router";
import { HomeownerDetail } from "@/features/admin/homeowners-screens";

export default function HomeownerDetailScreen() {
  const { id, created } = useLocalSearchParams<{ id: string; created?: string }>();
  return <HomeownerDetail key={id} id={id} created={created === "1"} />;
}
