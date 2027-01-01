import { api } from "./index";
import type { CameraAiSettings, Sensitivity, Zone, ZoneRequest } from "./preview-types";

const enc = encodeURIComponent;

/**
 * Zones and boundary lines of the signed-in Homeowner's cameras (as web/src/lib/api/endpoints/zones.ts).
 * Live mode: the real backend. Mock mode: the in-app mock API (src/mocks/preview.ts).
 */
export const zonesApi = {
  list: (cameraId?: string) =>
    api.get<{ items: Zone[] }>(`/zones${cameraId ? `?camera_id=${enc(cameraId)}` : ""}`).then((r) => r.items),
  create: (body: ZoneRequest) => api.post<Zone>("/zones", body),
  update: (id: string, body: Omit<ZoneRequest, "camera_id">) => api.put<Zone>(`/zones/${enc(id)}`, body),
  remove: (id: string) => api.delete<void>(`/zones/${enc(id)}`),
};

/** Sensitivity, face-obscured indicator and AI status of one camera. */
export const aiSettingsApi = {
  get: (cameraId: string) => api.get<CameraAiSettings>(`/cameras/${enc(cameraId)}/ai-settings`),
  update: (cameraId: string, body: { sensitivity: Sensitivity; face_obscured: boolean }) =>
    api.put<CameraAiSettings>(`/cameras/${enc(cameraId)}/ai-settings`, body),
};
