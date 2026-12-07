import { api } from "@/lib/api";
import type {
  AuditEntry,
  AuditLogQuery,
  CreateHomeownerRequest,
  Homeowner,
  HomeownerListQuery,
  Page,
  UpdateHomeownerRequest,
} from "@/lib/api/types";

/** UP-02: Administrator management of Homeowner accounts. */
export const homeownersApi = {
  list: (query: HomeownerListQuery = {}) =>
    api.get<Page<Homeowner>>("/admin/homeowners", { query: { ...query } }),
  get: (id: string) => api.get<Homeowner>(`/admin/homeowners/${encodeURIComponent(id)}`),
  create: (body: CreateHomeownerRequest) => api.post<Homeowner>("/admin/homeowners", body),
  update: (id: string, body: UpdateHomeownerRequest) =>
    api.patch<Homeowner>(`/admin/homeowners/${encodeURIComponent(id)}`, body),
  deactivate: (id: string) =>
    api.post<Homeowner>(`/admin/homeowners/${encodeURIComponent(id)}/deactivate`),
  reactivate: (id: string) =>
    api.post<Homeowner>(`/admin/homeowners/${encodeURIComponent(id)}/reactivate`),
  resetTwoFactor: (id: string) =>
    api.post<Homeowner>(`/admin/homeowners/${encodeURIComponent(id)}/reset-2fa`),
  sendPasswordLink: (id: string) =>
    api.post<void>(`/admin/homeowners/${encodeURIComponent(id)}/send-password-link`),
};

export const auditApi = {
  list: (query: AuditLogQuery = {}) =>
    api.get<Page<AuditEntry>>("/admin/audit-log", { query: { ...query } }),
};
