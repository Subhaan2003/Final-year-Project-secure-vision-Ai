import { api } from "@/lib/api";
import type { Analytics, RetentionInfo, SystemHealth } from "@/lib/api/preview-types";
import { getHealth } from "./system";

/** Where the person is, e.g. "Asia/Karachi". A day in a report is a day there. */
export const browserTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export const insightsApi = {
  /** Dashboard, analytics and the CSV report: all from the same answer. */
  analytics: (days: 7 | 30, cameraId?: string) =>
    api.get<Analytics>("/analytics", { query: { days, camera_id: cameraId, time_zone: browserTimeZone() } }),
  retention: () => api.get<RetentionInfo>("/evidence-retention"),
  systemHealth: () => api.get<SystemHealth>("/admin/system-health"),
  /** How long the API takes to answer this browser, in milliseconds. Does not touch the database. */
  async pingApi(signal?: AbortSignal): Promise<number> {
    const started = performance.now();
    await getHealth(signal);
    return Math.round(performance.now() - started);
  },
};
