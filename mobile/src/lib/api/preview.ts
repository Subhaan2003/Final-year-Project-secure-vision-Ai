import { apiBaseUrl, apiMode } from "@/lib/config";
import { assignScenes, setSceneHint } from "@/lib/preview-scene";
import { isPreviewPath, previewRoute, type PreviewCamera } from "@/mocks/preview";
import { getMe } from "./auth";
import { listCameras } from "./cameras";
import { createApiClient, type ApiClient } from "./client";
import { ApiError } from "./errors";
import { api } from "./index";
import type { CameraAiSettings, Sensitivity, Zone, ZoneRequest } from "./preview-types";
import type { Camera, MeResponse } from "./types";

/**
 * PREVIEW: the backend for these screens is not built yet (as on the web). In mock
 * mode they use the normal client (answered by the in-app mock API). In live mode
 * they are answered on the phone by the same preview handlers and never reach the
 * real backend. The only real calls are GET /me and GET /cameras (both exist), so the
 * preview shows the signed-in user's REAL cameras. Only names and switches are used:
 * the API never sends RTSP URLs or credentials.
 */

/** How long one read of /me and /cameras is reused (a screen makes several preview requests at once). */
const SYNC_MS = 10_000;
let sync: { at: number; account: Promise<{ me: MeResponse; cameras: Camera[] }> } | null = null;

function readAccount() {
  if (!sync || Date.now() - sync.at > SYNC_MS) {
    const account = (async () => {
      const me = await getMe();
      const cameras = me.user.role === "Homeowner" ? await listCameras() : [];
      return { me, cameras };
    })();
    sync = { at: Date.now(), account };
    account.catch(() => {
      sync = null;
    });
  }
  return sync.account;
}

/** Forget the cached account read (after a camera change, and in tests). */
export function resetPreviewSync(): void {
  sync = null;
}

function toPreviewCamera(c: Camera, ownerId: string): PreviewCamera {
  const updated = Date.parse(c.updated_at);
  return {
    id: c.id,
    owner_id: ownerId,
    name: c.name,
    ai_features: { ...c.ai_features },
    privacy_mode: c.privacy_mode,
    health: c.status === "online" ? "ok" : c.error_reason === "wrong_password" ? "auth_failed" : "no_response",
    health_changed_at: c.last_seen_at ? Date.parse(c.last_seen_at) : updated,
    updated_at: updated,
  };
}

function errorResponse(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function readBody(init?: RequestInit): Record<string, unknown> {
  try {
    const parsed = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/** fetch() for the preview screens in live mode: answered on the phone, never sent. */
export async function previewFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  let account: { me: MeResponse; cameras: Camera[] };
  try {
    account = await readAccount();
  } catch (error) {
    if (error instanceof ApiError) return errorResponse(error.status, error.code, error.message);
    return errorResponse(503, "NETWORK_ERROR", "Cannot reach the server. Check your connection.");
  }
  const href = typeof input === "string" ? input : "href" in input ? input.href : input.url;
  const path = (href.match(/^[a-z]+:\/\/[^/]+(\/[^?#]*)?/i)?.[1] ?? "/").replace(/^\/api\/v1/, "");
  if (!isPreviewPath(path)) return errorResponse(404, "NOT_FOUND", "Not found.");
  const query = new URLSearchParams(href.match(/\?([^#]*)/)?.[1] ?? "");
  const { me, cameras } = account;
  for (const [id, scene] of assignScenes(cameras)) setSceneHint(id, scene);
  const response = previewRoute((init?.method ?? "GET").toUpperCase(), path, readBody(init), query, {
    user: { id: me.user.id, role: me.user.role },
    cameras: cameras.map((c) => toPreviewCamera(c, me.user.id)),
    now: Date.now(),
    reseedOnChange: true,
  });
  return response ?? errorResponse(404, "NOT_FOUND", "Not found.");
}

function createPreviewClient(): ApiClient {
  if (apiMode() === "mock") return api;
  return createApiClient({
    baseUrl: apiBaseUrl(),
    // The real access token is never needed: previewFetch answers on the phone.
    getAccessToken: () => "preview",
    fetchImpl: previewFetch,
  });
}

const client = createPreviewClient();
const enc = encodeURIComponent;

/** PREVIEW (Sprints 3–4): endpoints behind the Zones and AI settings screens (no backend yet). */
export const zonesApi = {
  list: (cameraId?: string) =>
    client
      .get<{ items: Zone[] }>(`/zones${cameraId ? `?camera_id=${enc(cameraId)}` : ""}`)
      .then((r) => r.items),
  create: (body: ZoneRequest) => client.post<Zone>("/zones", body),
  update: (id: string, body: Omit<ZoneRequest, "camera_id">) => client.put<Zone>(`/zones/${enc(id)}`, body),
  remove: (id: string) => client.delete<void>(`/zones/${enc(id)}`),
};

export const aiSettingsApi = {
  get: (cameraId: string) => client.get<CameraAiSettings>(`/cameras/${enc(cameraId)}/ai-settings`),
  update: (cameraId: string, body: { sensitivity: Sensitivity; face_obscured: boolean }) =>
    client.put<CameraAiSettings>(`/cameras/${enc(cameraId)}/ai-settings`, body),
};
