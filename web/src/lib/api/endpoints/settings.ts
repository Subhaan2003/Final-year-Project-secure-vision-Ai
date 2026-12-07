import { api } from "@/lib/api";
import type { PlatformSettings, UpdateSettingsRequest } from "@/lib/api/types";

/** UP-06: platform settings (Administrator only). */
export const settingsApi = {
  get: () => api.get<PlatformSettings>("/admin/settings"),
  update: (body: UpdateSettingsRequest) => api.patch<PlatformSettings>("/admin/settings", body),
};
