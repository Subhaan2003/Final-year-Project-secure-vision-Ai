import { useLocalSearchParams } from "expo-router";
import { RoleGate } from "@/components/role-gate";
import { LiveFullScreen } from "@/features/live/live-full-screen";

export default function WatchScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RoleGate role="Homeowner">
      <LiveFullScreen id={id} />
    </RoleGate>
  );
}
