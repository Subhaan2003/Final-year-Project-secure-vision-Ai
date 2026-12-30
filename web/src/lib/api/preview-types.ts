/**
 * API types for zones, AI settings, events, incidents and notifications, which
 * the backend has, and for the preview pages (reports, system health), whose
 * shapes are a proposal for it.
 */

/** The four AI features produce these event types (no other kinds exist). */
export type EventType =
  | "person" // PD: person detection and tracking
  | "zone_entry" // UE: potential unauthorized entry into a restricted zone
  | "line_crossing" // UE: a boundary line was crossed
  | "loitering" // SA: more than 60 s in a loitering zone
  | "face_obscured" // SA: face-obscured indicator (review only)
  | "fire_smoke"; // FS: fire and smoke

export const EVENT_TYPES: EventType[] = [
  "person",
  "zone_entry",
  "line_crossing",
  "loitering",
  "face_obscured",
  "fire_smoke",
];

/** Wording follows the PID designs: AI results are always "potential". */
export const EVENT_LABELS: Record<EventType, string> = {
  person: "Potential person",
  zone_entry: "Potential zone entry",
  line_crossing: "Potential line crossing",
  loitering: "Potential loitering",
  face_obscured: "Face obscured (for review)",
  fire_smoke: "Potential fire or smoke",
};

/** Reasons offered when marking an event as a false alarm / false positive (SA-07, FS-07). */
export const FALSE_ALARM_REASONS: Record<EventType, string[]> = {
  person: ["Shadow or reflection", "Animal", "Family member or guest", "Other"],
  zone_entry: ["Family member or guest", "Delivery or service visit", "Animal", "Other"],
  line_crossing: ["Family member or guest", "Delivery or service visit", "Animal", "Other"],
  loitering: ["Family member or guest", "Waiting delivery driver", "Neighbour", "Other"],
  face_obscured: ["Helmet, cap or scarf for weather", "Wearing a mask for health", "Poor lighting", "Other"],
  fire_smoke: ["Cooking or barbecue", "Steam or fog", "Sunlight or headlights", "Other"],
};

export type ReviewStatus = "unreviewed" | "confirmed" | "false_alarm";

export interface SecurityEvent {
  id: string;
  type: EventType;
  /** null: the camera was removed. Its name, and the zone's, are the ones at the time of the event. */
  camera_id: string | null;
  camera_name: string;
  property_name: string;
  zone_id: string | null;
  zone_name: string | null;
  occurred_at: string;
  /** AI confidence 0–1. Always "potential", never a certainty. */
  confidence: number;
  /** SA-06: how long the person stayed (loitering events only). */
  loitering_seconds: number | null;
  /** Evidence: a still snapshot, a short clip or nothing. `evidence_id` is null once the file is deleted. */
  media:
    | { kind: "none" }
    | { kind: "snapshot"; evidence_id: string | null }
    | { kind: "clip"; seconds: number; evidence_id: string | null };
  review: {
    status: ReviewStatus;
    reason: string | null;
    note: string | null;
    reviewed_at: string | null;
  };
  incident_id: string | null;
  /** Test data from the simulator, not a real detection. */
  simulated: boolean;
}

export interface EventQuery {
  type?: EventType;
  camera_id?: string;
  zone_id?: string;
  /** ISO date-time bounds (inclusive from, exclusive to). */
  from?: string;
  to?: string;
  reviewed?: "yes" | "no";
  sort?: "newest" | "oldest" | "confidence";
  page?: number;
  page_size?: number;
}

export interface ReviewRequest {
  status: "confirmed" | "false_alarm";
  reason?: string;
  note?: string;
}

export type ZoneKind = "restricted" | "line" | "loitering" | "exclusion";
export type LineDirection = "in" | "out" | "both";
/** Points are fractions of the camera image (0–1), so they fit any size. */
export type Point = [number, number];

export interface Zone {
  id: string;
  camera_id: string;
  name: string;
  kind: ZoneKind;
  points: Point[];
  /** Boundary lines only: which crossing direction raises an event. */
  direction: LineDirection | null;
  created_at: string;
  updated_at: string;
}

export interface ZoneRequest {
  camera_id: string;
  name: string;
  kind: ZoneKind;
  points: Point[];
  direction: LineDirection | null;
}

export type Sensitivity = "low" | "medium" | "high";
/** "running" and "error" only when a machine reports its AI status; none does yet. */
export type PipelineStatus = "running" | "stopped" | "error" | "not_set_up";

export interface CameraAiSettings {
  camera_id: string;
  /** PD-04 */
  sensitivity: Sensitivity;
  /** SA-08: off by default. */
  face_obscured: boolean;
  /** PD-06. `since` is null when no machine reported it. */
  pipeline: { status: PipelineStatus; message: string; since: string | null };
}

export type IncidentStatus = "open" | "under_review" | "closed";
export type Severity = "low" | "medium" | "critical";

export interface IncidentActivity {
  at: string;
  by: string;
  kind: "created" | "status" | "escalated" | "reopened" | "note";
  text: string;
}

export interface Incident {
  id: string;
  title: string;
  status: IncidentStatus;
  severity: Severity;
  camera_name: string;
  event_ids: string[];
  notes: { id: string; text: string; by: string; at: string }[];
  activity: IncidentActivity[];
  created_at: string;
  updated_at: string;
}

export interface IncidentQuery {
  status?: IncidentStatus;
  severity?: Severity;
  from?: string;
}

/** An in-app alert. There is no push and no email. */
export interface AppNotification {
  id: string;
  event_id: string | null;
  event_type: EventType;
  camera_name: string;
  title: string;
  /** When it really happened. */
  occurred_at: string;
  /** When the server received it: later than `occurred_at` if the machine was offline. */
  created_at: string;
  /** Test data from the simulator, not a real detection. */
  simulated: boolean;
  read: boolean;
}

export interface NotificationSettings {
  by_type: Record<EventType, boolean>;
  /** Camera id -> on/off. Cameras missing here are on. */
  by_camera: Record<string, boolean>;
  /** Fixed by the platform (Administrator setting). */
  cooldown_minutes: number;
}

export interface Analytics {
  from: string;
  to: string;
  total: number;
  /** One entry per day (local date YYYY-MM-DD), oldest first. */
  days: { date: string; total: number; by_type: Record<EventType, number> }[];
  by_type: Record<EventType, number>;
  by_camera: { camera_id: string; camera_name: string; count: number }[];
  review: { confirmed: number; false_alarm: number; unreviewed: number };
}

export interface RetentionInfo {
  retention_days: number;
  total_items: number;
  oldest_at: string | null;
  /** Evidence that will be deleted in the next 7 days. */
  expiring_soon: number;
}

export type HealthState = "healthy" | "degraded" | "down";

export interface SystemHealth {
  checked_at: string;
  api: { state: HealthState; response_ms: number; version: string };
  database: { state: HealthState; response_ms: number; connections: number; max_connections: number };
  machines: {
    id: string;
    name: string;
    owner_name: string;
    property_name: string;
    state: HealthState;
    last_heartbeat_at: string;
    cameras_total: number;
    cameras_streaming: number;
    software_version: string;
    message: string | null;
  }[];
}
