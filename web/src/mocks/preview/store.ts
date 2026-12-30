import {
  EVENT_LABELS,
  EVENT_TYPES,
  FALSE_ALARM_REASONS,
  type EventType,
  type Incident,
  type LineDirection,
  type Point,
  type ReviewStatus,
  type Sensitivity,
  type SecurityEvent,
  type Severity,
  type ZoneKind,
} from "@/lib/api/preview-types";
import { clock, DAY, MINUTE } from "../clock";
import { getDb, saveDb, type MockCamera, type MockDb } from "../db";

/**
 * PROTOTYPE ONLY: data behind the preview screens (Sprints 3–6). Created on
 * first use from the cameras in the mock DB, so older saved mock data keeps
 * working. Everything is generated: no real footage and no real people.
 */
export interface MockEvent extends Omit<SecurityEvent, "occurred_at" | "review"> {
  owner_id: string;
  occurred_at: number;
  review: { status: ReviewStatus; reason: string | null; note: string | null; reviewed_at: number | null };
}

export interface MockZone {
  id: string;
  owner_id: string;
  camera_id: string;
  name: string;
  kind: ZoneKind;
  points: Point[];
  direction: LineDirection | null;
  created_at: number;
  updated_at: number;
}

export interface MockIncident extends Omit<Incident, "created_at" | "updated_at"> {
  owner_id: string;
  created_at: number;
  updated_at: number;
}

export interface MockNotification {
  id: string;
  owner_id: string;
  event_id: string | null;
  event_type: EventType;
  camera_name: string;
  title: string;
  created_at: number;
  read: boolean;
}

export interface MockMachine {
  id: string;
  owner_id: string;
  property_id: string;
  software_version: string;
  /** Milliseconds since the last heartbeat at seed time; online machines keep beating. */
  heartbeat: { online: true } | { online: false; last_at: number };
}

export interface PreviewData {
  events: MockEvent[];
  zones: MockZone[];
  incidents: MockIncident[];
  notifications: MockNotification[];
  notificationSettings: Record<string, { by_type: Record<EventType, boolean>; by_camera: Record<string, boolean> }>;
  aiSettings: Record<string, { sensitivity: Sensitivity; face_obscured: boolean }>;
  machines: MockMachine[];
  nextEventNumber: number;
  nextIncidentNumber: number;
}

/** Small deterministic random generator, so the demo data is the same every time. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}


/** Which AI feature (CM-05 switch) produces each event type. */
export const FEATURE_FOR: Record<EventType, keyof MockCamera["ai_features"]> = {
  person: "person_tracking",
  zone_entry: "unauthorized_entry",
  line_crossing: "unauthorized_entry",
  loitering: "suspicious_activity",
  face_obscured: "suspicious_activity",
  fire_smoke: "fire_smoke",
};

/** Starter zones for the seeded cameras (by camera id). */
const SEED_ZONES: Record<string, { name: string; kind: ZoneKind; points: Point[]; direction: LineDirection | null }[]> = {
  cam_front_gate: [
    { name: "Gate approach", kind: "restricted", points: [[0.36, 0.52], [0.64, 0.52], [0.76, 0.95], [0.24, 0.95]], direction: null },
    { name: "Boundary wall", kind: "line", points: [[0.06, 0.5], [0.94, 0.5]], direction: "in" },
    { name: "Porch", kind: "loitering", points: [[0.4, 0.3], [0.6, 0.3], [0.62, 0.5], [0.38, 0.5]], direction: null },
    { name: "Street", kind: "exclusion", points: [[0, 0.82], [0.2, 0.82], [0.2, 1], [0, 1]], direction: null },
  ],
  cam_backyard: [
    { name: "Lawn", kind: "loitering", points: [[0.15, 0.6], [0.85, 0.6], [0.92, 0.95], [0.08, 0.95]], direction: null },
    { name: "Neighbour's tree", kind: "exclusion", points: [[0.78, 0.12], [0.98, 0.12], [0.98, 0.5], [0.78, 0.5]], direction: null },
  ],
};

/** Starter zones: by seeded camera id, or by the camera's scene (live-mode mirrors of real cameras). */
function zoneTemplatesFor(camera: MockCamera) {
  if (SEED_ZONES[camera.id]) return SEED_ZONES[camera.id];
  if (camera.scene === "gate") return SEED_ZONES.cam_front_gate;
  if (camera.scene === "lawn") return SEED_ZONES.cam_backyard;
  return [];
}

function seedPreview(db: MockDb): PreviewData {
  const now = clock.now();
  const random = rng(20261209);
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const zones: MockZone[] = [];
  for (const camera of db.cameras) {
    for (const [i, z] of zoneTemplatesFor(camera).entries()) {
      zones.push({
        id: `zon_${camera.id.replace("cam_", "")}_${i + 1}`,
        owner_id: camera.owner_id,
        camera_id: camera.id,
        ...z,
        created_at: now - 20 * DAY,
        updated_at: now - 20 * DAY,
      });
    }
  }

  const raw: Omit<MockEvent, "id">[] = [];
  for (const camera of db.cameras) {
    const property = db.properties.find((p) => p.id === camera.property_id);
    const camZones = zones.filter((z) => z.camera_id === camera.id);
    // Seeded event types follow the camera's AI switches (face-obscured is off by default).
    const types = EVENT_TYPES.filter((t) => camera.ai_features[FEATURE_FOR[t]] && t !== "face_obscured").filter(
      (t) =>
        (t !== "zone_entry" || camZones.some((z) => z.kind === "restricted")) &&
        (t !== "line_crossing" || camZones.some((z) => z.kind === "line")) &&
        (t !== "loitering" || camZones.some((z) => z.kind === "loitering")),
    );
    const weighted = types.flatMap((t) => (t === "person" ? [t, t, t] : t === "fire_smoke" ? [t] : [t, t]));
    for (let day = 0; day < 30; day++) {
      const count = 2 + Math.floor(random() * 6);
      for (let n = 0; n < count; n++) {
        // Mostly daytime, some at night.
        const hour = random() < 0.8 ? 7 + Math.floor(random() * 15) : Math.floor(random() * 7);
        const start = new Date(now - day * DAY);
        start.setHours(hour, Math.floor(random() * 60), Math.floor(random() * 60), 0);
        const at = start.getTime();
        if (at >= now - 2 * MINUTE) continue;
        const type = pick(weighted);
        const zoneKind = type === "zone_entry" ? "restricted" : type === "line_crossing" ? "line" : type === "loitering" ? "loitering" : null;
        const zone = zoneKind ? camZones.find((z) => z.kind === zoneKind) ?? null : null;
        const age = now - at;
        const r = random();
        const status: ReviewStatus =
          age < 2 * DAY ? (r < 0.6 ? "unreviewed" : r < 0.85 ? "confirmed" : "false_alarm") : r < 0.05 ? "unreviewed" : r < 0.72 ? "confirmed" : "false_alarm";
        raw.push({
          owner_id: camera.owner_id,
          type,
          camera_id: camera.id,
          camera_name: camera.name,
          property_name: property?.name ?? "",
          zone_id: zone?.id ?? null,
          zone_name: zone?.name ?? null,
          occurred_at: at,
          confidence: Math.round((0.55 + random() * 0.42) * 100) / 100,
          loitering_seconds: type === "loitering" ? 62 + Math.floor(random() * 180) : null,
          media:
            random() < 0.4
              ? { kind: "clip", seconds: 8 + Math.floor(random() * 12), evidence_id: `evd_${raw.length + 1}` }
              : { kind: "snapshot", evidence_id: `evd_${raw.length + 1}` },
          review: {
            status,
            reason: status === "false_alarm" ? pick(FALSE_ALARM_REASONS[type]) : null,
            note: null,
            reviewed_at: status === "unreviewed" ? null : at + 20 * MINUTE,
          },
          incident_id: null,
          simulated: false,
        });
      }
    }
  }
  raw.sort((a, b) => a.occurred_at - b.occurred_at);
  const events: MockEvent[] = raw.map((e, i) => ({ ...e, id: `EVT-${1001 + i}` }));

  const ownerName = (id: string) => db.users.find((u) => u.id === id)?.full_name ?? "Homeowner";
  const recent = [...events].reverse();
  const incidents: MockIncident[] = [];
  const seeds: { type: EventType; title: string; status: Incident["status"]; severity: Severity }[] = [
    { type: "zone_entry", title: "Gate approach entry at night", status: "open", severity: "critical" },
    { type: "fire_smoke", title: "Smoke near the barbecue", status: "under_review", severity: "medium" },
    { type: "line_crossing", title: "Boundary wall crossing", status: "closed", severity: "low" },
    { type: "loitering", title: "Person waiting at the porch", status: "open", severity: "medium" },
  ];
  for (const s of seeds) {
    const event = recent.find((e) => e.type === s.type && e.review.status === "confirmed" && !e.incident_id);
    if (!event) continue;
    const id = `INC-${1001 + incidents.length}`;
    event.incident_id = id;
    const by = ownerName(event.owner_id);
    const created = event.occurred_at + 25 * MINUTE;
    const activity: Incident["activity"] = [
      { at: new Date(event.occurred_at).toISOString(), by: "System", kind: "created", text: `${EVENT_LABELS[event.type]} detected (${event.id}), pending human review` },
      { at: new Date(created).toISOString(), by, kind: "created", text: `Incident created from ${event.id}` },
    ];
    if (s.status !== "open") {
      activity.push({ at: new Date(created + 10 * MINUTE).toISOString(), by, kind: "status", text: "Status changed to Under review" });
    }
    if (s.status === "closed") {
      activity.push({ at: new Date(created + 40 * MINUTE).toISOString(), by, kind: "status", text: "Status changed to Closed" });
    }
    incidents.push({
      id,
      owner_id: event.owner_id,
      title: s.title,
      status: s.status,
      severity: s.severity,
      camera_name: event.camera_name,
      event_ids: [event.id],
      notes:
        s.status === "closed"
          ? [{ id: `${id}-n1`, text: "Delivery driver taking a short cut. No damage.", by, at: new Date(created + 35 * MINUTE).toISOString() }]
          : [],
      activity: activity.reverse(),
      created_at: created,
      updated_at: created + 40 * MINUTE,
    });
  }

  const notifications: MockNotification[] = recent.slice(0, 24).map((e, i) => ({
    id: `ntf_${e.id}`,
    owner_id: e.owner_id,
    event_id: e.id,
    event_type: e.type,
    camera_name: e.camera_name,
    title: `${EVENT_LABELS[e.type]} at ${e.camera_name}`,
    created_at: e.occurred_at + 5_000,
    read: i >= 6,
  }));

  const aiSettings: PreviewData["aiSettings"] = {};
  for (const c of db.cameras) aiSettings[c.id] = { sensitivity: "medium", face_obscured: false };

  return {
    events,
    zones,
    incidents,
    notifications,
    notificationSettings: {},
    aiSettings,
    machines: [
      { id: "mch_ayesha_home", owner_id: "usr_ayesha", property_id: "prp_ayesha_home", software_version: "0.9.2", heartbeat: { online: true } },
      { id: "mch_bilal_home", owner_id: "usr_bilal", property_id: "prp_bilal_home", software_version: "0.9.1", heartbeat: { online: false, last_at: now - 3 * 60 * MINUTE } },
    ],
    nextEventNumber: 1001 + events.length,
    nextIncidentNumber: 1001 + incidents.length,
  };
}


/**
 * The preview data for the current mock DB, created on first use. Applies
 * the evidence retention period (EE-08): older events are deleted.
 */
export function preview(): PreviewData {
  const db = getDb();
  if (!db.preview) {
    db.preview = seedPreview(db);
    saveDb();
  }
  const data = db.preview;
  const cutoff = clock.now() - db.settings.retention_days * DAY;
  if (data.events.some((e) => e.occurred_at < cutoff)) {
    const gone = new Set(data.events.filter((e) => e.occurred_at < cutoff).map((e) => e.id));
    data.events = data.events.filter((e) => !gone.has(e.id));
    data.notifications = data.notifications.filter((n) => !n.event_id || !gone.has(n.event_id));
    saveDb();
  }
  return data;
}
