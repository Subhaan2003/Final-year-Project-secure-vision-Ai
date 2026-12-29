import { api } from "@/lib/api";
import type { CameraAiSettings, Sensitivity, Zone, ZoneRequest } from "@/lib/api/preview-types";

const enc = encodeURIComponent;

/** Zones and boundary lines of the signed-in Homeowner's cameras. */
export const zonesApi = {
  list: (cameraId?: string) =>
    api.get<{ items: Zone[] }>("/zones", { query: { camera_id: cameraId } }).then((r) => r.items),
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
