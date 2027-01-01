import { api } from "@/lib/api";
import type { Incident, IncidentQuery, IncidentStatus, Severity } from "@/lib/api/preview-types";

const enc = encodeURIComponent;

/** Follow-ups the signed-in Homeowner started from an event. */
export const incidentsApi = {
  list: (q: IncidentQuery = {}) =>
    api.get<{ items: Incident[] }>("/incidents", { query: { ...q } }).then((r) => r.items),
  get: (id: string) => api.get<Incident>(`/incidents/${enc(id)}`),
  create: (body: { title: string; severity: Severity; event_id: string }) => api.post<Incident>("/incidents", body),
  /** Reopening a closed incident needs a reason. */
  setStatus: (id: string, status: IncidentStatus, reason?: string) =>
    api.post<Incident>(`/incidents/${enc(id)}/status`, { status, reason }),
  escalate: (id: string, reason: string) => api.post<Incident>(`/incidents/${enc(id)}/escalate`, { reason }),
  addNote: (id: string, text: string) => api.post<Incident>(`/incidents/${enc(id)}/notes`, { text }),
};
