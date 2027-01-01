import { http, HttpResponse } from "msw";
import { apiUrl } from "@/lib/config";
import type { Page } from "@/lib/api/types";
import {
  EVENT_TYPES,
  FALSE_ALARM_REASONS,
  type Analytics,
  type AppNotification,
  type CameraAiSettings,
  type EventType,
  type Incident,
  type IncidentStatus,
  type NotificationSettings,
  type Point,
  type RetentionInfo,
  type EventPage,
  type SecurityEvent,
  type Severity,
  type SystemHealth,
  type Zone,
  type ZoneKind,
} from "@/lib/api/preview-types";
import { clock, DAY } from "../clock";
import { getDb, newId, saveDb, type MockUser } from "../db";
import { apiError, authenticate, notFound, readJson, validationError } from "../http";
import {
  preview,
  type MockEvent,
  type MockIncident,
  type MockNotification,
  type MockZone,
} from "../preview/store";
import { findOwnCamera } from "./cameras";

/**
 * MOCK ONLY: zones, AI settings, events, incidents, notifications, analytics
 * and system health. They follow the same rules as the real API: every list is scoped to
 * the signed-in Homeowner, and nothing returns RTSP URLs or credentials.
 */
const iso = (ms: number) => new Date(ms).toISOString();

/** Copy without the internal owner_id (the API never returns it). */
function withoutOwner<T extends { owner_id: string }>(row: T): Omit<T, "owner_id"> {
  const copy: Partial<T> = { ...row };
  delete copy.owner_id;
  return copy as Omit<T, "owner_id">;
}

const hasEvidence = (e: MockEvent) => e.media.kind !== "none" && e.media.evidence_id !== null;

function toEvent(e: MockEvent): SecurityEvent {
  return {
    ...withoutOwner(e),
    evidence_delete_at: hasEvidence(e) ? iso(e.occurred_at + getDb().settings.retention_days * DAY) : null,
    occurred_at: iso(e.occurred_at),
    review: { ...e.review, reviewed_at: e.review.reviewed_at === null ? null : iso(e.review.reviewed_at) },
  };
}

function toZone(z: MockZone): Zone {
  return { ...withoutOwner(z), created_at: iso(z.created_at), updated_at: iso(z.updated_at) };
}

function toIncident(i: MockIncident): Incident {
  return { ...withoutOwner(i), created_at: iso(i.created_at), updated_at: iso(i.updated_at) };
}

function toNotification(n: MockNotification): AppNotification {
  const event = preview().events.find((e) => e.id === n.event_id);
  return {
    ...withoutOwner(n),
    occurred_at: iso(event?.occurred_at ?? n.created_at),
    created_at: iso(n.created_at),
    simulated: event?.simulated ?? false,
  };
}

function ownEvents(owner: MockUser) {
  return preview().events.filter((e) => e.owner_id === owner.id);
}

function findOwnEvent(owner: MockUser, id: unknown) {
  return preview().events.find((e) => e.id === id && e.owner_id === owner.id);
}

function findOwnIncident(owner: MockUser, id: unknown) {
  return preview().incidents.find((i) => i.id === id && i.owner_id === owner.id);
}

function paginate<T>(items: T[], url: URL, fallbackSize = 20): Page<T> {
  const size = Math.min(100, Math.max(1, Number(url.searchParams.get("page_size")) || fallbackSize));
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  return { items: items.slice((page - 1) * size, page * size), total: items.length, page, page_size: size };
}

const time = (value: string | null) => (value ? Date.parse(value) : Number.NaN);

/** Calendar date YYYY-MM-DD in a time zone, or null when the browser does not know the zone. */
function dateIn(timeZone: string): ((ms: number) => string) | null {
  try {
    const format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    return (ms) => format.format(ms);
  } catch {
    return null;
  }
}

/** YYYY-MM-DD, a number of days later or earlier. */
const shiftDate = (date: string, days: number) => iso(Date.parse(`${date}T00:00:00Z`) + days * DAY).slice(0, 10);

const emptyByType = () => Object.fromEntries(EVENT_TYPES.map((t) => [t, 0])) as Record<EventType, number>;

// ---------- Zones (UE-01, UE-02, UE-06, UE-07, UE-08, SA-01, PD-05) ----------

const ZONE_KINDS: ZoneKind[] = ["restricted", "line", "loitering", "exclusion"];

function validateZone(body: Record<string, unknown>, owner: MockUser, exceptId?: string) {
  const errors: Record<string, string> = {};
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) errors.name = "Enter a name.";
  else if (name.length > 60) errors.name = "Use 60 characters or fewer.";
  const kind = body.kind as ZoneKind;
  if (!ZONE_KINDS.includes(kind)) errors.kind = "Choose a type.";
  const points = Array.isArray(body.points) ? (body.points as unknown[]) : [];
  const valid = points.every(
    (p) => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === "number" && v >= 0 && v <= 1),
  );
  if (!valid) errors.points = "Draw the shape inside the camera image.";
  else if (kind === "line" && points.length !== 2) errors.points = "A boundary line needs exactly 2 points.";
  else if (kind !== "line" && (points.length < 3 || points.length > 20)) errors.points = "An area needs 3 to 20 points.";
  const direction = kind === "line" ? body.direction : null;
  if (kind === "line" && !["in", "out", "both"].includes(direction as string)) errors.direction = "Choose a direction.";
  const camera = findOwnCamera(owner, body.camera_id);
  if (
    camera &&
    name &&
    preview().zones.some(
      (z) => z.camera_id === camera.id && z.id !== exceptId && z.name.toLowerCase() === name.toLowerCase(),
    )
  ) {
    errors.name = "This camera already has a zone with this name.";
  }
  return { errors, value: { name, kind, points: points as Point[], direction: direction as Zone["direction"], camera_id: camera?.id ?? "" } };
}

const zoneHandlers = [
  http.get(apiUrl("/zones"), ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const cameraId = new URL(request.url).searchParams.get("camera_id");
    if (cameraId && !findOwnCamera(owner, cameraId)) return notFound();
    const items = preview()
      .zones.filter((z) => z.owner_id === owner.id && (!cameraId || z.camera_id === cameraId))
      .sort((a, b) => a.created_at - b.created_at)
      .map(toZone);
    return HttpResponse.json({ items });
  }),

  http.post(apiUrl("/zones"), async ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const body = await readJson<Record<string, unknown>>(request);
    if (!findOwnCamera(owner, body.camera_id)) return notFound();
    const { errors, value } = validateZone(body, owner);
    if (Object.keys(errors).length) return validationError(errors);
    const zone: MockZone = { id: newId("zon"), owner_id: owner.id, ...value, created_at: clock.now(), updated_at: clock.now() };
    preview().zones.push(zone);
    saveDb();
    return HttpResponse.json(toZone(zone), { status: 201 });
  }),

  http.put(apiUrl("/zones/:id"), async ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const zone = preview().zones.find((z) => z.id === params.id && z.owner_id === owner.id);
    if (!zone) return notFound();
    const body = await readJson<Record<string, unknown>>(request);
    const { errors, value } = validateZone({ ...body, camera_id: zone.camera_id }, owner, zone.id);
    if (Object.keys(errors).length) return validationError(errors);
    Object.assign(zone, value, { updated_at: clock.now() });
    saveDb();
    return HttpResponse.json(toZone(zone));
  }),

  http.delete(apiUrl("/zones/:id"), ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const data = preview();
    if (!data.zones.some((z) => z.id === params.id && z.owner_id === owner.id)) return notFound();
    data.zones = data.zones.filter((z) => z.id !== params.id);
    saveDb();
    return new HttpResponse(null, { status: 204 });
  }),
];

// ---------- AI settings (PD-04, PD-06, SA-08) ----------

function aiSettingsFor(owner: MockUser, cameraId: unknown): CameraAiSettings | null {
  const camera = findOwnCamera(owner, cameraId);
  if (!camera) return null;
  const data = preview();
  const saved = (data.aiSettings[camera.id] ??= { sensitivity: "medium", face_obscured: false });
  const anyOn = Object.values(camera.ai_features).some(Boolean);
  const pipeline: CameraAiSettings["pipeline"] = camera.privacy_mode
    ? { status: "stopped", message: "Privacy mode is on, so no video is analysed.", since: null }
    : !anyOn
      ? { status: "stopped", message: "All AI features are off for this camera.", since: null }
      : {
          // Like the backend: never "running" until a machine reports its AI status.
          status: "not_set_up",
          message: "No machine has reported AI for this camera, so no video is analysed yet.",
          since: null,
        };
  return { camera_id: camera.id, ...saved, pipeline };
}

const aiHandlers = [
  http.get(apiUrl("/cameras/:id/ai-settings"), ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const settings = aiSettingsFor(owner, params.id);
    return settings ? HttpResponse.json(settings) : notFound();
  }),

  http.put(apiUrl("/cameras/:id/ai-settings"), async ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const camera = findOwnCamera(owner, params.id);
    if (!camera) return notFound();
    const body = await readJson<{ sensitivity: string; face_obscured: boolean }>(request);
    const errors: Record<string, string> = {};
    if (!["low", "medium", "high"].includes(body.sensitivity ?? "")) errors.sensitivity = "Choose Low, Medium or High.";
    if (typeof body.face_obscured !== "boolean") errors.face_obscured = "Choose on or off.";
    else if (body.face_obscured && !camera.ai_features.suspicious_activity) {
      errors.face_obscured = "Turn on suspicious activity for this camera first.";
    }
    if (Object.keys(errors).length) return validationError(errors);
    preview().aiSettings[camera.id] = {
      sensitivity: body.sensitivity as CameraAiSettings["sensitivity"],
      face_obscured: body.face_obscured as boolean,
    };
    saveDb();
    return HttpResponse.json(aiSettingsFor(owner, camera.id));
  }),
];

// ---------- Events (EE-01..04, EE-06, EE-07, EE-09, UE-10, SA-06, SA-07, FS-07) ----------

const eventHandlers = [
  http.get(apiUrl("/events"), ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const url = new URL(request.url);
    const q = (k: string) => url.searchParams.get(k);
    const from = time(q("from"));
    const to = time(q("to"));
    const sort = q("sort") ?? "newest";
    const items = ownEvents(owner)
      .filter((e) => !q("type") || e.type === q("type"))
      .filter((e) => !q("camera_id") || e.camera_id === q("camera_id"))
      .filter((e) => !q("zone_id") || e.zone_id === q("zone_id"))
      .filter((e) => Number.isNaN(from) || e.occurred_at >= from)
      .filter((e) => Number.isNaN(to) || e.occurred_at < to)
      .filter((e) => !q("reviewed") || (q("reviewed") === "yes") === (e.review.status !== "unreviewed"))
      .sort((a, b) =>
        sort === "oldest"
          ? a.occurred_at - b.occurred_at
          : sort === "confidence"
            ? b.confidence - a.confidence || b.occurred_at - a.occurred_at
            : b.occurred_at - a.occurred_at,
      )
      .map(toEvent);
    return HttpResponse.json<EventPage>({ ...paginate(items, url), simulated: items.filter((e) => e.simulated).length });
  }),

  http.get(apiUrl("/events/:id"), ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const event = findOwnEvent(owner, params.id);
    return event ? HttpResponse.json(toEvent(event)) : notFound();
  }),

  http.post(apiUrl("/events/:id/review"), async ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const event = findOwnEvent(owner, params.id);
    if (!event) return notFound();
    const body = await readJson<{ status: string; reason: string; note: string }>(request);
    const note = typeof body.note === "string" ? body.note.trim() : "";
    if (body.status !== "confirmed" && body.status !== "false_alarm") {
      return validationError({ status: "Choose confirm or false alarm." });
    }
    if (note.length > 500) return validationError({ note: "Use 500 characters or fewer." });
    if (body.status === "false_alarm" && !FALSE_ALARM_REASONS[event.type].includes(body.reason ?? "")) {
      return validationError({ reason: "Choose a reason." });
    }
    event.review = {
      status: body.status,
      reason: body.status === "false_alarm" ? (body.reason as string) : null,
      note: note || null,
      reviewed_at: clock.now(),
    };
    saveDb();
    return HttpResponse.json(toEvent(event));
  }),
];

// ---------- Incidents (IM-01..IM-08) ----------

const SEVERITIES: Severity[] = ["low", "medium", "critical"];
const STATUS_LABEL: Record<IncidentStatus, string> = { open: "Open", under_review: "Under review", closed: "Closed" };
const SEVERITY_LABEL: Record<Severity, string> = { low: "Low", medium: "Medium", critical: "Critical" };

function log(incident: MockIncident, by: MockUser, kind: Incident["activity"][number]["kind"], text: string) {
  incident.activity.unshift({ at: iso(clock.now()), by: by.full_name, kind, text });
  incident.updated_at = clock.now();
}

const incidentHandlers = [
  http.get(apiUrl("/incidents"), ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const severity = url.searchParams.get("severity");
    const from = time(url.searchParams.get("from"));
    const items = preview()
      .incidents.filter((i) => i.owner_id === owner.id)
      .filter((i) => !status || i.status === status)
      .filter((i) => !severity || i.severity === severity)
      .filter((i) => Number.isNaN(from) || i.created_at >= from)
      .sort((a, b) => b.created_at - a.created_at)
      .map(toIncident);
    return HttpResponse.json({ items });
  }),

  http.get(apiUrl("/incidents/:id"), ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const incident = findOwnIncident(owner, params.id);
    return incident ? HttpResponse.json(toIncident(incident)) : notFound();
  }),

  http.post(apiUrl("/incidents"), async ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const body = await readJson<{ title: string; severity: string; event_id: string }>(request);
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const errors: Record<string, string> = {};
    if (title.length < 3 || title.length > 80) errors.title = "Use 3 to 80 characters.";
    if (!SEVERITIES.includes(body.severity as Severity)) errors.severity = "Choose a severity.";
    const event = findOwnEvent(owner, body.event_id);
    if (!event) errors.event_id = "Choose one of your events.";
    if (Object.keys(errors).length || !event) return validationError(errors);
    if (event.incident_id) {
      return apiError(409, "ALREADY_LINKED", `This event is already part of ${event.incident_id}.`);
    }
    if (event.review.status === "false_alarm") {
      return apiError(409, "FALSE_ALARM", "This event is marked as a false alarm, so it cannot start an incident.");
    }
    const data = preview();
    const id = `INC-${data.nextIncidentNumber++}`;
    const incident: MockIncident = {
      id,
      owner_id: owner.id,
      title,
      status: "open",
      severity: body.severity as Severity,
      camera_name: event.camera_name,
      event_ids: [event.id],
      notes: [],
      activity: [],
      created_at: clock.now(),
      updated_at: clock.now(),
    };
    log(incident, owner, "created", `Incident created from ${event.id}`);
    event.incident_id = id;
    data.incidents.push(incident);
    saveDb();
    return HttpResponse.json(toIncident(incident), { status: 201 });
  }),

  http.post(apiUrl("/incidents/:id/status"), async ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const incident = findOwnIncident(owner, params.id);
    if (!incident) return notFound();
    const body = await readJson<{ status: string; reason: string }>(request);
    const status = body.status as IncidentStatus;
    if (!(status in STATUS_LABEL)) return validationError({ status: "Choose a status." });
    if (status === incident.status) return apiError(409, "NO_CHANGE", `The incident is already ${STATUS_LABEL[status]}.`);
    if (incident.status === "closed") {
      // IM-07: reopening a closed incident needs a reason.
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      if (reason.length < 5) return validationError({ reason: "Say why you are reopening it (at least 5 characters)." });
      if (reason.length > 200) return validationError({ reason: "Use 200 characters or fewer." });
      incident.status = status;
      log(incident, owner, "reopened", `Reopened as ${STATUS_LABEL[status]}: ${reason}`);
    } else {
      incident.status = status;
      log(incident, owner, "status", `Status changed to ${STATUS_LABEL[status]}`);
    }
    saveDb();
    return HttpResponse.json(toIncident(incident));
  }),

  http.post(apiUrl("/incidents/:id/escalate"), async ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const incident = findOwnIncident(owner, params.id);
    if (!incident) return notFound();
    if (incident.status === "closed") return apiError(409, "CLOSED", "Reopen the incident before escalating it.");
    if (incident.severity === "critical") return apiError(409, "ALREADY_CRITICAL", "This incident is already Critical.");
    const body = await readJson<{ reason: string }>(request);
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (reason.length < 5) return validationError({ reason: "Say why you are escalating it (at least 5 characters)." });
    if (reason.length > 200) return validationError({ reason: "Use 200 characters or fewer." });
    const from = incident.severity;
    incident.severity = SEVERITIES[SEVERITIES.indexOf(from) + 1];
    log(incident, owner, "escalated", `Escalated from ${SEVERITY_LABEL[from]} to ${SEVERITY_LABEL[incident.severity]}: ${reason}`);
    saveDb();
    return HttpResponse.json(toIncident(incident));
  }),

  http.post(apiUrl("/incidents/:id/notes"), async ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const incident = findOwnIncident(owner, params.id);
    if (!incident) return notFound();
    const body = await readJson<{ text: string }>(request);
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) return validationError({ text: "Write a note." });
    if (text.length > 1000) return validationError({ text: "Use 1000 characters or fewer." });
    incident.notes.unshift({ id: newId("note"), text, by: owner.full_name, at: iso(clock.now()) });
    log(incident, owner, "note", "Added a note");
    saveDb();
    return HttpResponse.json(toIncident(incident));
  }),
];

// ---------- Notifications (NA-01..NA-07) ----------

function settingsFor(owner: MockUser): NotificationSettings {
  const saved = preview().notificationSettings[owner.id];
  return {
    by_type: { ...Object.fromEntries(EVENT_TYPES.map((t) => [t, true])), ...saved?.by_type } as Record<EventType, boolean>,
    // Without cameras that were removed since.
    by_camera: Object.fromEntries(Object.entries(saved?.by_camera ?? {}).filter(([id]) => findOwnCamera(owner, id))),
    cooldown_minutes: getDb().settings.alert_cooldown_minutes,
  };
}

const notificationHandlers = [
  http.get(apiUrl("/notifications"), ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const url = new URL(request.url);
    const unreadOnly = url.searchParams.get("unread") === "true";
    const mine = preview().notifications.filter((n) => n.owner_id === owner.id);
    const items = mine
      .filter((n) => !unreadOnly || !n.read)
      .sort((a, b) => b.created_at - a.created_at)
      .map(toNotification);
    return HttpResponse.json({ ...paginate(items, url), unread: mine.filter((n) => !n.read).length });
  }),

  http.post(apiUrl("/notifications/:id/read"), async ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const n = preview().notifications.find((x) => x.id === params.id && x.owner_id === owner.id);
    if (!n) return notFound();
    const body = await readJson<{ read: boolean }>(request);
    n.read = body.read !== false;
    saveDb();
    return HttpResponse.json(toNotification(n));
  }),

  http.post(apiUrl("/notifications/read-all"), ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    for (const n of preview().notifications) if (n.owner_id === owner.id) n.read = true;
    saveDb();
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(apiUrl("/notification-settings"), ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    return HttpResponse.json(settingsFor(owner));
  }),

  http.put(apiUrl("/notification-settings"), async ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const body = await readJson<{ by_type: Record<string, unknown>; by_camera: Record<string, unknown> }>(request);
    const byType = body.by_type ?? {};
    const byCamera = body.by_camera ?? {};
    const typesOk = EVENT_TYPES.every((t) => typeof byType[t] === "boolean");
    const camerasOk = Object.entries(byCamera).every(([id, v]) => typeof v === "boolean" && findOwnCamera(owner, id));
    if (!typesOk || !camerasOk) return validationError({ settings: "Some settings are invalid." });
    preview().notificationSettings[owner.id] = {
      by_type: byType as Record<EventType, boolean>,
      by_camera: byCamera as Record<string, boolean>,
    };
    saveDb();
    return HttpResponse.json(settingsFor(owner));
  }),
];

// ---------- Analytics (DR-01..DR-03) and retention (EE-08) ----------

const insightHandlers = [
  http.get(apiUrl("/analytics"), ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const url = new URL(request.url);
    const timeZone = url.searchParams.get("time_zone");
    if (!timeZone) return validationError({ time_zone: "This field is required." });
    const dateOf = dateIn(timeZone);
    if (!dateOf) return validationError({ time_zone: "Unknown time zone. Use a name like Asia/Karachi." });
    const cameraId = url.searchParams.get("camera_id");
    if (cameraId && !findOwnCamera(owner, cameraId)) return notFound();
    const days = url.searchParams.get("days") === "30" ? 30 : 7;
    const today = dateOf(clock.now());
    const dayList: Analytics["days"] = Array.from({ length: days }, (_, n) => ({
      date: shiftDate(today, n - days + 1),
      total: 0,
      simulated: 0,
      by_type: emptyByType(),
    }));
    const byDate = new Map(dayList.map((d) => [d.date, d]));
    const byType = emptyByType();
    const byCamera = new Map<string, Analytics["by_camera"][number]>();
    const review = { confirmed: 0, false_alarm: 0, unreviewed: 0 };
    let total = 0;
    let simulated = 0;
    for (const e of ownEvents(owner)) {
      const day = byDate.get(dateOf(e.occurred_at));
      if (!day || (cameraId && e.camera_id !== cameraId)) continue;
      total++;
      day.total++;
      day.by_type[e.type]++;
      byType[e.type]++;
      review[e.review.status]++;
      if (e.simulated) {
        simulated++;
        day.simulated++;
      }
      const name = getDb().cameras.find((c) => c.id === e.camera_id)?.name ?? e.camera_name;
      const key = e.camera_id ?? `removed:${e.property_name}:${name}`;
      const row = byCamera.get(key) ?? { camera_id: e.camera_id, camera_name: name, property_name: e.property_name, count: 0 };
      row.count++;
      byCamera.set(key, row);
    }
    return HttpResponse.json<Analytics>({
      time_zone: timeZone,
      // The zone is the browser's own, so its local midnight is the right one.
      from: new Date(`${dayList[0].date}T00:00:00`).toISOString(),
      to: new Date(`${shiftDate(today, 1)}T00:00:00`).toISOString(),
      total,
      simulated,
      days: dayList,
      by_type: byType,
      by_camera: [...byCamera.values()].sort((a, b) => b.count - a.count),
      review,
    });
  }),

  http.get(apiUrl("/evidence-retention"), ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const days = getDb().settings.retention_days;
    const kept = ownEvents(owner).filter(hasEvidence);
    const soon = clock.now() - (days - 7) * DAY;
    return HttpResponse.json<RetentionInfo>({
      retention_days: days,
      total_items: kept.length,
      oldest_at: kept.length ? iso(Math.min(...kept.map((e) => e.occurred_at))) : null,
      expiring_soon: kept.filter((e) => e.occurred_at < soon).length,
    });
  }),
];

// ---------- System health (DR-04, Administrator) ----------

const healthHandlers = [
  http.get(apiUrl("/admin/system-health"), ({ request }) => {
    const admin = authenticate(request, "Administrator");
    if (admin instanceof Response) return admin;
    const db = getDb();
    const now = clock.now();
    const machines: SystemHealth["machines"] = preview().machines.map((m) => {
      const property = db.properties.find((p) => p.id === m.property_id);
      const owner = db.users.find((u) => u.id === m.owner_id);
      const cameras = db.cameras.filter((c) => c.property_id === m.property_id);
      const contact = m.heartbeat.online;
      const online = contact ? cameras.filter((c) => c.health === "ok").length : 0;
      const missing = cameras.length - online;
      return {
        id: m.id,
        name: `${property?.name ?? "Home"} machine`,
        owner_name: owner?.full_name ?? "",
        property_name: property ? `${property.name}, ${property.city}` : "",
        state: !contact ? "down" : missing > 0 ? "degraded" : "healthy",
        last_contact_at: iso(m.heartbeat.online ? now - 8_000 : m.heartbeat.last_at),
        cameras_total: cameras.length,
        cameras_online: online,
        software_version: m.software_version,
        message: !contact
          ? "No contact for more than 2 minutes. The machine may be off or offline."
          : missing > 0
            ? `${missing} ${missing === 1 ? "camera is" : "cameras are"} not online.`
            : null,
      };
    });
    const lastCleanup = iso(now - (now % DAY));
    return HttpResponse.json<SystemHealth>({
      checked_at: iso(now),
      api_version: "0.3.0",
      database: { state: "healthy", response_ms: 6, connections: 4, max_connections: 60 },
      cleanup: { state: "healthy", enabled: true, last_run_at: lastCleanup, last_success_at: lastCleanup, files_deleted: 0, message: null },
      machines,
    });
  }),
];

export const previewHandlers = [
  ...zoneHandlers,
  ...aiHandlers,
  ...eventHandlers,
  ...incidentHandlers,
  ...notificationHandlers,
  ...insightHandlers,
  ...healthHandlers,
];

