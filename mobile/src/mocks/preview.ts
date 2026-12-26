/**
 * PREVIEW ONLY: answers the requests of the preview screens on the phone, with the
 * same rules and messages as the web (web/src/mocks/handlers/preview.ts and
 * web/src/mocks/preview/store.ts). The backend has no endpoints for them yet, so
 * these requests never go over the network, in mock or live mode.
 *
 * Every list is scoped to the signed-in Homeowner, and nothing here holds or returns
 * RTSP URLs or camera credentials (a PreviewCamera has no such fields).
 */
import type { CameraAiFeatures, Role } from "@/lib/api/types";
import type { CameraAiSettings, LineDirection, Point, Sensitivity, Zone, ZoneKind } from "@/lib/api/preview-types";
import { sceneHint } from "@/lib/preview-scene";

/** What the preview needs to know about a camera (names and switches only). */
export interface PreviewCamera {
  id: string;
  owner_id: string;
  name: string;
  ai_features: CameraAiFeatures;
  privacy_mode: boolean;
  health: "ok" | "no_response" | "auth_failed";
  health_changed_at: number;
  updated_at: number;
}

/** The signed-in user and their cameras, for one request. */
export interface PreviewContext {
  user: { id: string; role: Role };
  /** All cameras the data was made from (mock mode: every demo camera). */
  cameras: PreviewCamera[];
  now: number;
  /** Live mode: make the demo data again when the user's cameras change (as the web). */
  reseedOnChange: boolean;
}

interface StoredZone {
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

interface PreviewData {
  zones: StoredZone[];
  aiSettings: Record<string, { sensitivity: Sensitivity; face_obscured: boolean }>;
  fingerprint: string;
  nextId: number;
}

const DAY = 24 * 60 * 60 * 1000;

/** Starter zones for the demo cameras (by camera id), as on the web. */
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

/** Starter zones: by demo camera id, or by the camera's scene (live mode, real cameras). */
function zoneTemplatesFor(camera: PreviewCamera) {
  if (SEED_ZONES[camera.id]) return SEED_ZONES[camera.id];
  const scene = sceneHint(camera.id);
  if (scene === "gate") return SEED_ZONES.cam_front_gate;
  if (scene === "lawn") return SEED_ZONES.cam_backyard;
  return [];
}

const fingerprintOf = (cameras: PreviewCamera[]) =>
  JSON.stringify(cameras.map((c) => [c.id, c.name, c.ai_features]).sort());

function seed(cameras: PreviewCamera[], now: number): PreviewData {
  const zones: StoredZone[] = [];
  const aiSettings: PreviewData["aiSettings"] = {};
  for (const camera of cameras) {
    for (const [i, z] of zoneTemplatesFor(camera).entries()) {
      zones.push({
        id: `zon_${camera.id.replace("cam_", "")}_${i + 1}`,
        owner_id: camera.owner_id,
        camera_id: camera.id,
        ...z,
        points: z.points.map(([x, y]) => [x, y] as Point),
        created_at: now - 20 * DAY,
        updated_at: now - 20 * DAY,
      });
    }
    aiSettings[camera.id] = { sensitivity: "medium", face_obscured: false };
  }
  return { zones, aiSettings, fingerprint: fingerprintOf(cameras), nextId: 1 };
}

let data: PreviewData | null = null;

/** Forgets the preview data (sign-out in tests, and resetMockDb). */
export function resetPreviewData(): void {
  data = null;
}

/** The preview data for these cameras, made on first use (as the web). */
function store(ctx: PreviewContext): PreviewData {
  if (!data || (ctx.reseedOnChange && data.fingerprint !== fingerprintOf(ctx.cameras))) {
    data = seed(ctx.cameras, ctx.now);
  }
  return data;
}

// ---------- HTTP helpers (the same error bodies as the API) ----------

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function apiError(status: number, code: string, message: string, details?: Record<string, unknown>): Response {
  return json(status, { error: { code, message, ...(details ? { details } : {}) } });
}

const notFound = () => apiError(404, "NOT_FOUND", "Not found.");

function validationError(fields: Record<string, string>): Response {
  return apiError(422, "VALIDATION_ERROR", "Some fields are invalid.", { fields });
}

const iso = (ms: number) => new Date(ms).toISOString();

function toZone(z: StoredZone): Zone {
  return {
    id: z.id,
    camera_id: z.camera_id,
    name: z.name,
    kind: z.kind,
    points: z.points,
    direction: z.direction,
    created_at: iso(z.created_at),
    updated_at: iso(z.updated_at),
  };
}

// ---------- Zones (UE-01, UE-02, UE-06, UE-07, UE-08, SA-01, PD-05) ----------

const ZONE_KINDS: ZoneKind[] = ["restricted", "line", "loitering", "exclusion"];

function validateZone(d: PreviewData, body: Record<string, unknown>, own: PreviewCamera[], exceptId?: string) {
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
  const camera = own.find((c) => c.id === body.camera_id);
  if (!camera) errors.camera_id = "Choose one of your cameras.";
  if (
    camera &&
    name &&
    d.zones.some((z) => z.camera_id === camera.id && z.id !== exceptId && z.name.toLowerCase() === name.toLowerCase())
  ) {
    errors.name = "This camera already has a zone with this name.";
  }
  return {
    errors,
    value: {
      name,
      kind,
      points: points as Point[],
      direction: direction as Zone["direction"],
      camera_id: camera?.id ?? "",
    },
  };
}

// ---------- AI settings (PD-04, PD-06, SA-08) ----------

function aiSettingsFor(d: PreviewData, camera: PreviewCamera): CameraAiSettings {
  const saved = (d.aiSettings[camera.id] ??= { sensitivity: "medium", face_obscured: false });
  const anyOn = Object.values(camera.ai_features).some(Boolean);
  const pipeline: CameraAiSettings["pipeline"] = camera.privacy_mode
    ? { status: "stopped", message: "Privacy mode is on, so no video is analysed.", since: iso(camera.updated_at) }
    : !anyOn
      ? { status: "stopped", message: "All AI features are off for this camera.", since: iso(camera.updated_at) }
      : camera.health !== "ok"
        ? {
            status: "error",
            message:
              camera.health === "auth_failed"
                ? "The camera rejected its login, so there is no video to analyse."
                : "The camera is not responding, so there is no video to analyse.",
            since: iso(camera.health_changed_at),
          }
        : { status: "running", message: "Analysing video on the on-premises machine.", since: iso(camera.health_changed_at) };
  return { camera_id: camera.id, ...saved, pipeline };
}

/** True for the paths the preview answers. */
export function isPreviewPath(path: string): boolean {
  return /^\/zones(\/[^/]+)?$/.test(path) || /^\/cameras\/[^/]+\/ai-settings$/.test(path);
}

/**
 * Answers one preview request, or null when the path is not a preview one.
 * The caller has already checked that the user is signed in.
 */
export function previewRoute(
  method: string,
  path: string,
  body: Record<string, unknown>,
  query: URLSearchParams,
  ctx: PreviewContext,
): Response | null {
  if (!isPreviewPath(path)) return null;
  if (ctx.user.role !== "Homeowner") return apiError(403, "FORBIDDEN", "You do not have permission to do this.");
  const d = store(ctx);
  const own = ctx.cameras.filter((c) => c.owner_id === ctx.user.id);
  const ownerId = ctx.user.id;

  if (path === "/zones") {
    if (method === "GET") {
      const cameraId = query.get("camera_id");
      const items = d.zones
        .filter((z) => z.owner_id === ownerId && (!cameraId || z.camera_id === cameraId))
        .sort((a, b) => a.created_at - b.created_at)
        .map(toZone);
      return json(200, { items });
    }
    if (method === "POST") {
      const { errors, value } = validateZone(d, body, own);
      if (Object.keys(errors).length) return validationError(errors);
      const zone: StoredZone = {
        id: `zon_new_${d.nextId++}`,
        owner_id: ownerId,
        ...value,
        created_at: ctx.now,
        updated_at: ctx.now,
      };
      d.zones.push(zone);
      return json(201, toZone(zone));
    }
  }

  const zoneMatch = path.match(/^\/zones\/([^/]+)$/);
  if (zoneMatch) {
    const id = decodeURIComponent(zoneMatch[1]);
    const zone = d.zones.find((z) => z.id === id && z.owner_id === ownerId);
    if (!zone) return notFound();
    if (method === "PUT") {
      const { errors, value } = validateZone(d, { ...body, camera_id: zone.camera_id }, own, zone.id);
      if (Object.keys(errors).length) return validationError(errors);
      Object.assign(zone, value, { updated_at: ctx.now });
      return json(200, toZone(zone));
    }
    if (method === "DELETE") {
      d.zones = d.zones.filter((z) => z.id !== id);
      return new Response(null, { status: 204 });
    }
  }

  const aiMatch = path.match(/^\/cameras\/([^/]+)\/ai-settings$/);
  if (aiMatch) {
    const camera = own.find((c) => c.id === decodeURIComponent(aiMatch[1]));
    if (!camera) return notFound();
    if (method === "GET") return json(200, aiSettingsFor(d, camera));
    if (method === "PUT") {
      const errors: Record<string, string> = {};
      const sensitivity = typeof body.sensitivity === "string" ? body.sensitivity : "";
      if (!["low", "medium", "high"].includes(sensitivity)) errors.sensitivity = "Choose Low, Medium or High.";
      if (typeof body.face_obscured !== "boolean") errors.face_obscured = "Choose on or off.";
      else if (body.face_obscured && !camera.ai_features.suspicious_activity) {
        errors.face_obscured = "Turn on suspicious activity for this camera first.";
      }
      if (Object.keys(errors).length) return validationError(errors);
      d.aiSettings[camera.id] = {
        sensitivity: sensitivity as Sensitivity,
        face_obscured: body.face_obscured as boolean,
      };
      return json(200, aiSettingsFor(d, camera));
    }
  }

  return notFound();
}
