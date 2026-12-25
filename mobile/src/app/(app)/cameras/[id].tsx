import { useLocalSearchParams } from "expo-router";
import { CameraDetail } from "@/features/cameras/camera-detail";

export default function CameraDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <CameraDetail id={id} />;
}
