import { useLocalSearchParams } from "expo-router";
import { NewCamera } from "@/features/cameras/new-camera";

export default function NewCameraScreen() {
  const { property_id } = useLocalSearchParams<{ property_id?: string }>();
  return <NewCamera propertyId={property_id} />;
}
