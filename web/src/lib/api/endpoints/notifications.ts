import { api } from "@/lib/api";
import type { AppNotification, NotificationSettings } from "@/lib/api/preview-types";
import type { Page } from "@/lib/api/types";

/** In-app alerts of the signed-in Homeowner. */
export const notificationsApi = {
  /** `unread` in the answer counts all unread ones, whatever the filter. */
  list: (q: { unread?: boolean; page?: number; page_size?: number } = {}) =>
    api.get<Page<AppNotification> & { unread: number }>("/notifications", {
      query: { ...q, unread: q.unread || undefined },
    }),
  setRead: (id: string, read: boolean) =>
    api.post<AppNotification>(`/notifications/${encodeURIComponent(id)}/read`, { read }),
  readAll: () => api.post<void>("/notifications/read-all"),
  settings: () => api.get<NotificationSettings>("/notification-settings"),
  saveSettings: (body: Pick<NotificationSettings, "by_type" | "by_camera">) =>
    api.put<NotificationSettings>("/notification-settings", body),
};
