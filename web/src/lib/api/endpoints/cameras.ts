import { api } from "@/lib/api";
import type {
  Camera,
  CameraAiFeatures,
  ConnectionChangeRequest,
  StreamSession,
  CreateCameraRequest,
  UpdateCameraRequest,
} from "@/lib/api/types";

/**
 * CM-01..03: the signed-in Homeowner's cameras. Credentials are only ever
 * sent (never received); responses contain no RTSP URL or credentials.
 */
export const camerasApi = {
  list: (propertyId?: string) =>
    api
      .get<{ items: Camera[] }>("/cameras", { query: { property_id: propertyId } })
      .then((r) => r.items),
  get: (id: string) => api.get<Camera>(`/cameras/${encodeURIComponent(id)}`),
  create: (body: CreateCameraRequest) => api.post<Camera>("/cameras", body),
  update: (id: string, body: UpdateCameraRequest) =>
    api.patch<Camera>(`/cameras/${encodeURIComponent(id)}`, body),
  /** CM-06: new details are applied only after a successful test. */
  changeConnection: (id: string, body: ConnectionChangeRequest) =>
    api.post<Camera>(`/cameras/${encodeURIComponent(id)}/connection-change`, body),
  /** CM-05: per-camera AI feature switches. */
  setAiFeatures: (id: string, body: CameraAiFeatures) =>
    api.put<Camera>(`/cameras/${encodeURIComponent(id)}/ai-features`, body),
  /** CM-09: privacy mode on/off (audited). */
  setPrivacy: (id: string, enabled: boolean) =>
    api.post<Camera>(`/cameras/${encodeURIComponent(id)}/privacy`, { enabled }),
  /** LM-01: a 5-minute live-view session. Never contains the RTSP URL or credentials. */
  streamSession: (id: string) =>
    api.post<StreamSession>(`/cameras/${encodeURIComponent(id)}/stream-session`),
  remove: (id: string) => api.delete<void>(`/cameras/${encodeURIComponent(id)}`),
  /** CM-03: asks the on-premises machine to test the camera; poll get() for the result. */
  test: (id: string) => api.post<Camera>(`/cameras/${encodeURIComponent(id)}/test`),
};
