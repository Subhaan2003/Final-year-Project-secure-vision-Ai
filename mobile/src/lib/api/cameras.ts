import { api } from "./index";
import type { Camera } from "./types";

/**
 * Keeps only the fields of the Camera contract. The API never sends an RTSP URL or
 * camera credentials; if a field like that ever appeared by mistake, it is dropped
 * here and never reaches a screen, a log or the query cache.
 */
export function pickCamera(raw: Camera): Camera {
  return {
    id: raw.id,
    property_id: raw.property_id,
    property_name: raw.property_name,
    name: raw.name,
    location_label: raw.location_label,
    has_credentials: raw.has_credentials,
    status: raw.status,
    last_seen_at: raw.last_seen_at,
    error_reason: raw.error_reason,
    last_test: raw.last_test,
    ai_features: { ...raw.ai_features },
    privacy_mode: raw.privacy_mode,
    ai_active: raw.ai_active,
    connection_change: raw.connection_change,
    created_at: raw.created_at,
    updated_at: raw.updated_at,
  };
}

/** GET /cameras: the signed-in Homeowner's cameras with live status (CM-04). */
export async function listCameras(): Promise<Camera[]> {
  const res = await api.get<{ items: Camera[] }>("/cameras");
  return res.items.map(pickCamera);
}
