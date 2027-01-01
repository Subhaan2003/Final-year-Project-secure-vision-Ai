import { api } from "@/lib/api";
import type { EventPage, EventQuery, ReviewRequest, SecurityEvent } from "@/lib/api/preview-types";

const enc = encodeURIComponent;

const list = (q: EventQuery = {}) => api.get<EventPage>("/events", { query: { ...q } });

/** The most events one timeline day shows (10 requests of 100). */
export const MAX_EVENTS_AT_ONCE = 1000;

/** Every event that matches, not only one page (up to MAX_EVENTS_AT_ONCE). */
async function listAll(q: Omit<EventQuery, "page" | "page_size">): Promise<Pick<EventPage, "items" | "total" | "simulated">> {
  const found = new Map<string, SecurityEvent>(); // by id: an event saved in between moves the pages
  const size = 100;
  for (let page = 1; ; page++) {
    const res = await list({ ...q, page, page_size: size });
    for (const e of res.items) found.set(e.id, e);
    if (page * size >= Math.min(res.total, MAX_EVENTS_AT_ONCE)) {
      return { items: [...found.values()], total: res.total, simulated: res.simulated };
    }
  }
}

/** Security events of the signed-in Homeowner, and their review. */
export const eventsApi = {
  list,
  listAll,
  get: (id: string) => api.get<SecurityEvent>(`/events/${enc(id)}`),
  review: (id: string, body: ReviewRequest) => api.post<SecurityEvent>(`/events/${enc(id)}/review`, body),
};

/** Signed links to snapshots and clips. They work for 5 minutes. */
export const evidenceApi = {
  /** 404: the file does not exist, e.g. the machine never uploaded it. */
  viewUrl: (id: string) => api.get<{ url: string }>(`/evidence/${enc(id)}/view-url`).then((r) => r.url),
  /** Evidence id -> link (null: never uploaded). One request for a whole list. */
  viewUrls: (ids: string[]) =>
    api
      .get<{ items: { evidence_id: string; url: string | null }[] }>("/evidence/view-urls", { query: { ids: ids.join(",") } })
      .then((r) => Object.fromEntries(r.items.map((i) => [i.evidence_id, i.url]))),
};
