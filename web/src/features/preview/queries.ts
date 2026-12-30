import { camerasApi } from "@/lib/api/endpoints/cameras";
import { insightsApi } from "@/lib/api/endpoints/insights";
import { notificationsApi } from "@/lib/api/endpoints/notifications";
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

/** How often the app looks for new alerts while its tab is visible. */
export const NOTIFICATIONS_POLL_MS = 30_000;

/** The number in the menu. Refreshed with everything else under "notifications". */
export const unreadCountQuery = {
  queryKey: ["notifications", "unread-count"],
  queryFn: () => notificationsApi.list({ unread: true, page_size: 1 }).then((r) => r.unread),
  refetchInterval: NOTIFICATIONS_POLL_MS,
};

/** Counts for the dashboard and the analytics page. Always asked again when a page opens. */
export const analyticsQuery = (days: 7 | 30, cameraId = "") => ({
  queryKey: ["analytics", days, cameraId],
  queryFn: () => insightsApi.analytics(days, cameraId || undefined),
  staleTime: 0,
});
