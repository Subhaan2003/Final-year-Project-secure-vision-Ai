import { api } from "@/lib/api";
import type { Camera, CreateCameraRequest, UpdateCameraRequest } from "@/lib/api/types";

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
  remove: (id: string) => api.delete<void>(`/cameras/${encodeURIComponent(id)}`),
  /** CM-03: asks the on-premises machine to test the camera; poll get() for the result. */
  test: (id: string) => api.post<Camera>(`/cameras/${encodeURIComponent(id)}/test`),
};
