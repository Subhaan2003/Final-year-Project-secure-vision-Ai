import { api as appApi } from "@/lib/api";
import { createApiClient, type ApiClient } from "@/lib/api/client";
import { config } from "@/lib/config";
import type { Analytics, RetentionInfo, SystemHealth } from "@/lib/api/preview-types";

/**
 * PROTOTYPE: the backend for these screens is not built yet. In mock mode
 * they use the normal client (answered by the Mock Service Worker). In live
 * mode they are answered inside the browser (see ../preview-live.ts) and
 * never reach the real backend; the demo data uses the real camera names.
 */
function createPreviewClient(): ApiClient {
  if (config.apiMode === "mock") return appApi;
  return createApiClient({
    baseUrl: config.apiBaseUrl,
    // Replaced by a demo token inside previewFetch; the real token is never needed here.
    getAccessToken: () => "preview",
    refreshAccessToken: async () => null,
    fetchImpl: async (input, init) => (await import("../preview-live")).previewFetch(input, init),
  });
}

const api = createPreviewClient();

export const insightsApi = {
  analytics: (days: 7 | 30, cameraId?: string) =>
    api.get<Analytics>("/analytics", { query: { days, camera_id: cameraId } }),
  retention: () => api.get<RetentionInfo>("/evidence-retention"),
  systemHealth: () => api.get<SystemHealth>("/admin/system-health"),
};
