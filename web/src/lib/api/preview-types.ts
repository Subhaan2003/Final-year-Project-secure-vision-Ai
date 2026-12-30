import type { Page } from "./types";

/** API types for zones, AI settings, events, incidents, notifications, analytics and system health. */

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
  /** The daily cleanup deletes the snapshot or clip after this time. null: there is none (any more). */
  evidence_delete_at: string | null;
}

export interface EventPage extends Page<SecurityEvent> {
  /** How many of `total` are simulated. */
  simulated: number;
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
  time_zone: string;
  /** From the start of the first day up to the end of today (exclusive). */
  from: string;
  to: string;
  total: number;
  /** How many of `total` are test data from the simulator. */
  simulated: number;
  /** One entry per day (YYYY-MM-DD in `time_zone`), oldest first. Days without events are 0. */
  days: { date: string; total: number; simulated: number; by_type: Record<EventType, number> }[];
  by_type: Record<EventType, number>;
  /** camera_id null: the camera was removed. Its events still count, under the name saved with them. */
  by_camera: { camera_id: string | null; camera_name: string; property_name: string; count: number }[];
  review: { confirmed: number; false_alarm: number; unreviewed: number };
}

export interface RetentionInfo {
  retention_days: number;
  /** Snapshots and clips of this Homeowner's events. */
  total_items: number;
  oldest_at: string | null;
  /** Evidence whose time is over within 7 days. */
  expiring_soon: number;
}

/** "unknown": never reported. */
export type HealthState = "healthy" | "degraded" | "down" | "unknown";

/** Only measured values. null means that it was never reported. */
export interface SystemHealth {
  checked_at: string;
  api_version: string;
  database: { state: HealthState; response_ms: number; connections: number; max_connections: number };
  /** The daily deletion of old snapshots and clips. */
  cleanup: {
    state: HealthState;
    /** false: not set up on the server. */
    enabled: boolean;
    last_run_at: string | null;
    last_success_at: string | null;
    /** By the last run. */
    files_deleted: number | null;
    message: string | null;
  };
  machines: {
    id: string;
    name: string;
    owner_name: string;
    property_name: string;
    state: HealthState;
    last_contact_at: string | null;
    cameras_total: number;
    cameras_online: number;
    software_version: string | null;
    message: string | null;
  }[];
}
