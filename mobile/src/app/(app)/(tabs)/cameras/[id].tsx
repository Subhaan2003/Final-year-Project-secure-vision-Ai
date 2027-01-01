import { useLocalSearchParams } from "expo-router";
import { CameraDetail } from "@/features/cameras/camera-detail";

export default function CameraDetailScreen() {
  const { id, added } = useLocalSearchParams<{ id: string; added?: string }>();
  return <CameraDetail key={id} id={id} added={added === "1"} />;
}
