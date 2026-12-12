import { camerasApi } from "@/lib/api/endpoints/cameras";
import { zonesApi } from "@/lib/api/endpoints/preview";

/** The Homeowner's cameras (same cache entry as the Cameras page). */
export const camerasQuery = {
  queryKey: ["cameras", { propertyId: "" }],
  queryFn: () => camerasApi.list(undefined),
};

export const zonesQuery = (cameraId?: string) => ({
  queryKey: ["zones", cameraId ?? "all"],
  queryFn: () => zonesApi.list(cameraId),
});
