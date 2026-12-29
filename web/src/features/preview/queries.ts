import { camerasApi } from "@/lib/api/endpoints/cameras";
import { previewZonesApi } from "@/lib/api/endpoints/preview";
import { zonesApi } from "@/lib/api/endpoints/zones";

/** The Homeowner's cameras (same cache entry as the Cameras page). */
export const camerasQuery = {
  queryKey: ["cameras", { propertyId: "" }],
  queryFn: () => camerasApi.list(undefined),
};

export const zonesQuery = (cameraId?: string) => ({
  queryKey: ["zones", cameraId ?? "all"],
  queryFn: () => zonesApi.list(cameraId),
});

/** Zones of the demo events, for the event pages that are still a preview. */
export const previewZonesQuery = (cameraId?: string) => ({
  queryKey: ["zones", "preview", cameraId ?? "all"],
  queryFn: () => previewZonesApi.list(cameraId),
});
