import { api as appApi } from "@/lib/api";
import { createApiClient, type ApiClient } from "@/lib/api/client";
import { config } from "@/lib/config";
import type { Page } from "@/lib/api/types";
import type {
  Analytics,
  AppNotification,
  CameraAiSettings,
  EventQuery,
  Incident,
  IncidentQuery,
  IncidentStatus,
  NotificationSettings,
  RetentionInfo,
  ReviewRequest,
  SecurityEvent,
  Sensitivity,
  Severity,
  SystemHealth,
  Zone,
  ZoneRequest,
} from "@/lib/api/preview-types";

const enc = encodeURIComponent;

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

/** PROTOTYPE (Sprints 3–6): endpoints behind the preview screens (no backend yet). */
export const zonesApi = {
  list: (cameraId?: string) =>
    api.get<{ items: Zone[] }>("/zones", { query: { camera_id: cameraId } }).then((r) => r.items),
  create: (body: ZoneRequest) => api.post<Zone>("/zones", body),
  update: (id: string, body: Omit<ZoneRequest, "camera_id">) => api.put<Zone>(`/zones/${enc(id)}`, body),
  remove: (id: string) => api.delete<void>(`/zones/${enc(id)}`),
};

export const aiSettingsApi = {
  get: (cameraId: string) => api.get<CameraAiSettings>(`/cameras/${enc(cameraId)}/ai-settings`),
  update: (cameraId: string, body: { sensitivity: Sensitivity; face_obscured: boolean }) =>
    api.put<CameraAiSettings>(`/cameras/${enc(cameraId)}/ai-settings`, body),
};

export const eventsApi = {
  list: (q: EventQuery = {}) => api.get<Page<SecurityEvent>>("/events", { query: { ...q } }),
  get: (id: string) => api.get<SecurityEvent>(`/events/${enc(id)}`),
  review: (id: string, body: ReviewRequest) => api.post<SecurityEvent>(`/events/${enc(id)}/review`, body),
};

export const incidentsApi = {
  list: (q: IncidentQuery = {}) =>
    api.get<{ items: Incident[] }>("/incidents", { query: { ...q } }).then((r) => r.items),
  get: (id: string) => api.get<Incident>(`/incidents/${enc(id)}`),
  create: (body: { title: string; severity: Severity; event_id: string }) => api.post<Incident>("/incidents", body),
  setStatus: (id: string, status: IncidentStatus, reason?: string) =>
    api.post<Incident>(`/incidents/${enc(id)}/status`, { status, reason }),
  escalate: (id: string, reason: string) => api.post<Incident>(`/incidents/${enc(id)}/escalate`, { reason }),
  addNote: (id: string, text: string) => api.post<Incident>(`/incidents/${enc(id)}/notes`, { text }),
};

export const notificationsApi = {
  list: (q: { unread?: boolean; page?: number } = {}) =>
    api.get<Page<AppNotification> & { unread: number }>("/notifications", {
      query: { unread: q.unread || undefined, page: q.page },
    }),
  setRead: (id: string, read: boolean) => api.post<AppNotification>(`/notifications/${enc(id)}/read`, { read }),
  readAll: () => api.post<void>("/notifications/read-all"),
  settings: () => api.get<NotificationSettings>("/notification-settings"),
  saveSettings: (body: Pick<NotificationSettings, "by_type" | "by_camera">) =>
    api.put<NotificationSettings>("/notification-settings", body),
};

export const insightsApi = {
  analytics: (days: 7 | 30, cameraId?: string) =>
    api.get<Analytics>("/analytics", { query: { days, camera_id: cameraId } }),
  retention: () => api.get<RetentionInfo>("/evidence-retention"),
  systemHealth: () => api.get<SystemHealth>("/admin/system-health"),
};
