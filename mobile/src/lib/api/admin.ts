import { api } from "./index";
import type {
  AuditEntry,
  AuditLogQuery,
  CreateHomeownerRequest,
  Homeowner,
  HomeownerListQuery,
  Page,
  PlatformSettings,
  UpdateHomeownerRequest,
  UpdateSettingsRequest,
} from "./types";

/** `?a=1&b=2` from the set values only. */
function queryString(query: Record<string, string | number | undefined>): string {
  const parts = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join("&")}` : "";
}

const homeownerPath = (id: string) => `/admin/homeowners/${encodeURIComponent(id)}`;

/** UP-02 / UP-09 / UP-10: Administrator management of Homeowner accounts (as the web). */
export const homeownersApi = {
  list: (query: HomeownerListQuery = {}) =>
    api.get<Page<Homeowner>>(`/admin/homeowners${queryString({ ...query })}`),
  get: (id: string) => api.get<Homeowner>(homeownerPath(id)),
  create: (body: CreateHomeownerRequest) => api.post<Homeowner>("/admin/homeowners", body),
  update: (id: string, body: UpdateHomeownerRequest) => api.patch<Homeowner>(homeownerPath(id), body),
  deactivate: (id: string) => api.post<Homeowner>(`${homeownerPath(id)}/deactivate`),
  reactivate: (id: string) => api.post<Homeowner>(`${homeownerPath(id)}/reactivate`),
  resetTwoFactor: (id: string) => api.post<Homeowner>(`${homeownerPath(id)}/reset-2fa`),
  sendPasswordLink: (id: string) => api.post<void>(`${homeownerPath(id)}/send-password-link`),
};

/** UP-02 / UP-06: the audit trail, optionally for one account. */
export const auditApi = {
  list: (query: AuditLogQuery = {}) => api.get<Page<AuditEntry>>(`/admin/audit-log${queryString({ ...query })}`),
};

/** UP-06: platform settings (Administrator only). */
export const settingsApi = {
  get: () => api.get<PlatformSettings>("/admin/settings"),
  update: (body: UpdateSettingsRequest) => api.patch<PlatformSettings>("/admin/settings", body),
};
