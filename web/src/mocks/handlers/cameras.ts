import { http, HttpResponse } from "msw";
import { apiUrl } from "@/lib/config";
import type { Camera, ConnectionChange } from "@/lib/api/types";
import {
  cameraCredentialsSchema,
  newCameraSchema,
  normalizeRtspUrl,
  updateCameraSchema,
} from "@/lib/validation/camera";
import { aiFeaturesSchema, DEFAULT_AI_FEATURES } from "@/lib/validation/ai";
import { fieldErrors } from "@/lib/validation/fields";
import { clock } from "../clock";
import { getDb, newId, saveDb, type CameraHealth, type MockCamera, type MockUser } from "../db";
import { addAudit } from "../audit";
import { apiError, authenticate, notFound, readJson, validationError } from "../http";
import { preview } from "../preview/store";
import { findOwnProperty } from "./properties";

/**
 * Public view of a camera. Never includes rtsp_url, username or password.
 * A pending connection test resolves once the simulated on-premises machine
 * has "reported back".
 */
export function toCamera(c: MockCamera): Camera {
  settleConnectionChange(c);
  const property = getDb().properties.find((p) => p.id === c.property_id);
  const t = c.last_test;
  const done = t !== null && clock.now() >= t.completes_at;
  return {
    id: c.id,
    property_id: c.property_id,
    property_name: property?.name ?? "",
    name: c.name,
    location_label: c.location_label,
    ai_features: { ...c.ai_features },
    privacy_mode: c.privacy_mode,
    ai_active: false, // like the backend: until a machine reports that its AI is running
    has_credentials: Boolean(c.rtsp_url && c.username && c.password),
    status: c.health === "ok" ? "online" : c.health === "no_response" ? "offline" : "error",
    // While streaming the camera is seen continuously; otherwise it was last
    // seen when it stopped.
    last_seen_at: new Date(c.health === "ok" ? clock.now() : c.health_changed_at).toISOString(),
    error_reason: c.health === "no_response" ? "no_response" : c.health === "auth_failed" ? "wrong_password" : null,
    unsupported_codec: null,
    last_test: t && {
      status: done ? t.outcome : "pending",
      message: done ? t.message : "Waiting for the on-premises machine to test the camera…",
      requested_at: new Date(t.requested_at).toISOString(),
      completed_at: done ? new Date(t.completes_at).toISOString() : null,
    },
    connection_change: toConnectionChange(c),
    created_at: new Date(c.created_at).toISOString(),
    updated_at: new Date(c.updated_at).toISOString(),
  };
}

/**
 * CM-06: once the on-premises machine has tested new connection details,
 * apply them on success or drop them on failure. The old details stay in
 * use until then.
 */
function settleConnectionChange(c: MockCamera): void {
  const change = c.connection_change;
  if (!change || change.settled || clock.now() < change.completes_at) return;
  if (change.outcome === "success" && change.candidate) {
    Object.assign(c, change.candidate);
    setHealth(c, "ok");
    c.last_test = {
      requested_at: change.requested_at,
      completes_at: change.completes_at,
      outcome: "success",
      message: testMessages.ok,
    };
    c.updated_at = change.completes_at;
  }
  change.candidate = null; // never keep untested/rejected secrets around
  change.settled = true;
  saveDb();
}

function toConnectionChange(c: MockCamera): ConnectionChange | null {
  const change = c.connection_change;
  if (!change) return null;
  const status = !change.settled ? "pending" : change.outcome === "success" ? "applied" : "rejected";
  return {
    status,
    message:
      status === "pending"
        ? "The on-premises machine is testing the new connection details…"
        : status === "applied"
          ? "The new connection details passed the test and are now in use."
          : `The new details failed the test: ${change.message} Your current connection details were kept.`,
    requested_at: new Date(change.requested_at).toISOString(),
    completed_at: change.settled ? new Date(change.completes_at).toISOString() : null,
  };
}

export function findOwnCamera(owner: MockUser, id: unknown): MockCamera | undefined {
  return getDb().cameras.find((c) => c.id === id && c.owner_id === owner.id);
}

/**
 * CM-08: the same stream may not be added twice at one property. (Different
 * homes can reuse the same private IP address, so the check is per property.)
 */
export function duplicateStreamResponse(
  propertyId: string,
  rtspUrl: string,
  exceptCameraId?: string,
): Response | null {
  const wanted = normalizeRtspUrl(rtspUrl);
  const existing = getDb().cameras.find(
    (c) => c.property_id === propertyId && c.id !== exceptCameraId && normalizeRtspUrl(c.rtsp_url) === wanted,
  );
  if (!existing) return null;
  const property = getDb().properties.find((p) => p.id === propertyId);
  // Names the existing camera, never echoes the address back.
  const message = `This stream is already added as “${existing.name}” at ${property?.name ?? "this property"}. Nothing was saved.`;
  return apiError(409, "DUPLICATE_STREAM", message, { fields: { rtsp_url: message } });
}

export const choosePropertyError = { property_id: "Choose one of your properties." };

/** How long the simulated on-premises machine takes to report a result. */
export const SIMULATED_TEST_MS = 2000;

/**
 * MOCK ONLY — stands in for the on-premises machine, which in production
 * opens the RTSP stream on the home network and reports to the backend over
 * an authenticated channel (team decision for CM-03).
 * Demo rules: a host containing "unreachable" or ending in ".invalid" does
 * not respond; the password "wrong" is rejected; anything else connects.
 */
export function probeCamera(details: { rtsp_url: string; password: string }): CameraHealth {
  const host = new URL(details.rtsp_url).hostname;
  if (host.includes("unreachable") || host.endsWith(".invalid")) return "no_response";
  if (details.password === "wrong") return "auth_failed";
  return "ok";
}

export const testMessages: Record<CameraHealth, string> = {
  ok: "The on-premises machine connected to the camera stream.",
  no_response: "The camera did not respond to the on-premises machine (connection timed out).",
  auth_failed: "The camera rejected the username or password.",
};

/** Records a health change (keeps the time of the change for "last seen"). */
export function setHealth(c: MockCamera, health: CameraHealth): void {
  if (c.health === health) return;
  c.health = health;
  c.health_changed_at = clock.now();
}

export const cameraHandlers = [
  http.get(apiUrl("/cameras"), ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const propertyId = new URL(request.url).searchParams.get("property_id");
    const items = getDb()
      .cameras.filter((c) => c.owner_id === owner.id)
      .filter((c) => !propertyId || c.property_id === propertyId)
      .sort((a, b) => a.created_at - b.created_at || a.name.localeCompare(b.name))
      .map(toCamera);
    return HttpResponse.json<{ items: Camera[] }>({ items });
  }),

  http.post(apiUrl("/cameras"), async ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const parsed = newCameraSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(fieldErrors(parsed.error));
    if (!findOwnProperty(owner, parsed.data.property_id)) return validationError(choosePropertyError);
    const duplicate = duplicateStreamResponse(parsed.data.property_id, parsed.data.rtsp_url);
    if (duplicate) return duplicate;

    const now = clock.now();
    const camera: MockCamera = {
      id: newId("cam"),
      owner_id: owner.id,
      ...parsed.data,
      location_label: parsed.data.location_label || null,
      ai_features: { ...DEFAULT_AI_FEATURES },
      privacy_mode: false,
      health: probeCamera(parsed.data),
      health_changed_at: now,
      sim_override: null,
      interrupted_until: null,
      last_test: null,
      connection_change: null,
      created_at: now,
      updated_at: now,
    };
    getDb().cameras.push(camera);
    saveDb();
    return HttpResponse.json<Camera>(toCamera(camera), { status: 201 });
  }),

  http.get(apiUrl("/cameras/:id"), ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const camera = findOwnCamera(owner, params.id);
    return camera ? HttpResponse.json<Camera>(toCamera(camera)) : notFound();
  }),

  http.patch(apiUrl("/cameras/:id"), async ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const camera = findOwnCamera(owner, params.id);
    if (!camera) return notFound();
    const parsed = updateCameraSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(fieldErrors(parsed.error));
    const { name, location_label, property_id } = parsed.data;
    if (property_id !== undefined && !findOwnProperty(owner, property_id)) {
      return validationError(choosePropertyError);
    }
    // Moving the camera must not create a duplicate at the new property.
    const duplicate = duplicateStreamResponse(property_id ?? camera.property_id, camera.rtsp_url, camera.id);
    if (duplicate) return duplicate;
    if (name !== undefined) camera.name = name;
    if (location_label !== undefined) camera.location_label = location_label || null;
    if (property_id !== undefined) camera.property_id = property_id;
    camera.updated_at = clock.now();
    saveDb();
    return HttpResponse.json<Camera>(toCamera(camera));
  }),

  http.delete(apiUrl("/cameras/:id"), ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const camera = findOwnCamera(owner, params.id);
    if (!camera) return notFound();
    getDb().cameras = getDb().cameras.filter((c) => c !== camera);
    // Its events stay; their snapshots and clips are deleted.
    for (const e of getDb().preview?.events ?? []) {
      if (e.camera_id !== camera.id) continue;
      e.camera_id = null;
      e.zone_id = null;
      if (e.media.kind !== "none") e.media = { ...e.media, evidence_id: null };
    }
    saveDb();
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(apiUrl("/cameras/:id/test"), ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const camera = findOwnCamera(owner, params.id);
    if (!camera) return notFound();
    if (camera.last_test && clock.now() < camera.last_test.completes_at) {
      return apiError(409, "CONFLICT", "A connection test is already running for this camera.");
    }
    const now = clock.now();
    // The on-premises machine probes the camera as it is right now.
    const health = camera.sim_override ?? probeCamera(camera);
    setHealth(camera, health);
    camera.last_test = {
      requested_at: now,
      completes_at: now + SIMULATED_TEST_MS,
      outcome: health === "ok" ? "success" : "failed",
      message: testMessages[health],
    };
    saveDb();
    return HttpResponse.json<Camera>(toCamera(camera), { status: 202 });
  }),

  http.post(apiUrl("/cameras/:id/connection-change"), async ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const camera = findOwnCamera(owner, params.id);
    if (!camera) return notFound();
    settleConnectionChange(camera);
    if (camera.connection_change && !camera.connection_change.settled) {
      return apiError(409, "CONFLICT", "New connection details are already being tested.");
    }
    const parsed = cameraCredentialsSchema.strict().safeParse(await readJson(request));
    if (!parsed.success) return validationError(fieldErrors(parsed.error));
    const duplicate = duplicateStreamResponse(camera.property_id, parsed.data.rtsp_url, camera.id);
    if (duplicate) return duplicate;

    const now = clock.now();
    const health = probeCamera(parsed.data);
    camera.connection_change = {
      candidate: parsed.data,
      requested_at: now,
      completes_at: now + SIMULATED_TEST_MS,
      outcome: health === "ok" ? "success" : "failed",
      message: testMessages[health],
      settled: false,
    };
    saveDb();
    return HttpResponse.json<Camera>(toCamera(camera), { status: 202 });
  }),

  /** CM-05: switch the four AI features on or off for one camera. */
  http.put(apiUrl("/cameras/:id/ai-features"), async ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const camera = findOwnCamera(owner, params.id);
    if (!camera) return notFound();
    const parsed = aiFeaturesSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(fieldErrors(parsed.error));
    camera.ai_features = parsed.data;
    // The face-obscured indicator is part of suspicious activity (SA-08).
    const saved = preview().aiSettings[camera.id];
    if (saved && !parsed.data.suspicious_activity) saved.face_obscured = false;
    camera.updated_at = clock.now();
    saveDb();
    return HttpResponse.json<Camera>(toCamera(camera));
  }),

  /** CM-09: privacy mode stops live view and AI processing; audited. */
  http.post(apiUrl("/cameras/:id/privacy"), async ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const camera = findOwnCamera(owner, params.id);
    if (!camera) return notFound();
    const { enabled } = await readJson<{ enabled: boolean }>(request);
    if (typeof enabled !== "boolean") return validationError({ enabled: "Send true or false." });
    if (camera.privacy_mode !== enabled) {
      camera.privacy_mode = enabled;
      camera.updated_at = clock.now();
      const property = getDb().properties.find((p) => p.id === camera.property_id);
      addAudit(owner, enabled ? "camera.privacy_on" : "camera.privacy_off", {
        type: "camera",
        id: camera.id,
        label: `${camera.name} (${property?.name ?? "property"})`,
      });
      saveDb();
    }
    return HttpResponse.json<Camera>(toCamera(camera));
  }),
];
