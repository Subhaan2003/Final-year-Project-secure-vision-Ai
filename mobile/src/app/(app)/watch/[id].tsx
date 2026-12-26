import { useLocalSearchParams } from "expo-router";
import { LiveFullScreen } from "@/features/live/live-full-screen";

export default function WatchScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <LiveFullScreen id={id} />;
}
