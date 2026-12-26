import { api } from "./index";
import type {
  Camera,
  CameraAiFeatures,
  CameraConnectionRequest,
  NewCameraRequest,
  UpdateCameraRequest,
} from "./types";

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

const cameraPath = (id: string) => `/cameras/${encodeURIComponent(id)}`;

/** GET /cameras/{id}: one camera (CM-04, CM-10). */
export async function getCamera(id: string): Promise<Camera> {
  return pickCamera(await api.get<Camera>(cameraPath(id)));
}

/** POST /cameras/{id}/privacy: privacy mode on or off (CM-09, written to the audit log). */
export async function setCameraPrivacy(id: string, enabled: boolean): Promise<Camera> {
  return pickCamera(await api.post<Camera>(`${cameraPath(id)}/privacy`, { enabled }));
}

/** PUT /cameras/{id}/ai-features: the four AI switches (CM-05). */
export async function setCameraAiFeatures(id: string, features: CameraAiFeatures): Promise<Camera> {
  return pickCamera(await api.put<Camera>(`${cameraPath(id)}/ai-features`, features));
}

/**
 * POST /cameras: add a camera (CM-01, CM-08). The connection details go to the server
 * once; only the public camera comes back. A duplicate stream at the same property
 * is refused with 409 DUPLICATE_STREAM.
 */
export async function createCamera(body: NewCameraRequest): Promise<Camera> {
  return pickCamera(await api.post<Camera>("/cameras", body));
}

/** PATCH /cameras/{id}: name, location label and property (CM-02, CM-07). */
export async function updateCamera(id: string, body: UpdateCameraRequest): Promise<Camera> {
  return pickCamera(await api.patch<Camera>(cameraPath(id), body));
}

/** DELETE /cameras/{id}: remove the camera and its stored connection details (CM-02). */
export async function removeCamera(id: string): Promise<void> {
  await api.delete<void>(cameraPath(id));
}

/** POST /cameras/{id}/test: ask the on-premises machine to test the camera (CM-03). */
export async function testCamera(id: string): Promise<Camera> {
  return pickCamera(await api.post<Camera>(`${cameraPath(id)}/test`));
}

/**
 * POST /cameras/{id}/connection-change: new connection details (CM-06). They are tested
 * by the on-premises machine first and replace the old ones only if the test passes.
 */
export async function changeCameraConnection(id: string, body: CameraConnectionRequest): Promise<Camera> {
  return pickCamera(await api.post<Camera>(`${cameraPath(id)}/connection-change`, body));
}

/** GET /cameras: the signed-in Homeowner's cameras with live status (CM-04), optionally for one property. */
export async function listCameras(propertyId?: string): Promise<Camera[]> {
  const query = propertyId ? `?property_id=${encodeURIComponent(propertyId)}` : "";
  const res = await api.get<{ items: Camera[] }>(`/cameras${query}`);
  return res.items.map(pickCamera);
}
