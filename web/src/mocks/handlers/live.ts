import { http, HttpResponse } from "msw";
import { apiUrl } from "@/lib/config";
import type { GatewayState, StreamSession } from "@/lib/api/types";
import { clock, MINUTE } from "../clock";
import { getDb, newToken, saveDb } from "../db";
import { apiError, authenticate, notFound } from "../http";
import { findOwnCamera } from "./cameras";

/** Project rule: live-view tokens live for 5 minutes. */
export const STREAM_TOKEN_TTL_MS = 5 * MINUTE;

/** Mock stand-in for the MediaMTX gateway (no MediaMTX yet). */
export const mockGatewayUrl = (cameraId: string) => apiUrl(`/__mock/gateway/${cameraId}`);

export const liveHandlers = [
  // Backend: issues a short-lived token. Never returns the RTSP URL or credentials.
  http.post(apiUrl("/cameras/:id/stream-session"), ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const camera = findOwnCamera(owner, params.id);
    if (!camera) return notFound();
    if (camera.privacy_mode) {
      return apiError(409, "PRIVACY_MODE", "Privacy mode is on for this camera, so live view is off.");
    }
    const db = getDb();
    db.streamTokens = db.streamTokens.filter((t) => t.expires_at > clock.now());
    const token = newToken();
    const expires_at = clock.now() + STREAM_TOKEN_TTL_MS;
    db.streamTokens.push({ token, camera_id: camera.id, user_id: owner.id, expires_at });
    saveDb();
    return HttpResponse.json<StreamSession>({
      token,
      expires_in: STREAM_TOKEN_TTL_MS / 1000,
      expires_at: new Date(expires_at).toISOString(),
      gateway_url: mockGatewayUrl(camera.id),
      protocol: "mock",
    });
  }),

  // Mock gateway: opens a feed only with a valid token for this camera.
  http.get(apiUrl("/__mock/gateway/:cameraId/session"), ({ request, params }) => {
    const header = request.headers.get("Authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const db = getDb();
    const grant = db.streamTokens.find((t) => t.token === token);
    // LM-04: a token only opens the one camera it was issued for, and only for 5 minutes.
    if (!grant || grant.camera_id !== params.cameraId || grant.expires_at <= clock.now()) {
      return apiError(401, "STREAM_TOKEN_INVALID", "This live-view link is not valid or has expired.");
    }
    const camera = db.cameras.find((c) => c.id === params.cameraId);
    const viewer = db.users.find((u) => u.id === grant.user_id);
    // The camera must still belong to the viewer, who must still be active.
    if (!camera || !viewer || viewer.status !== "active" || camera.owner_id !== viewer.id) {
      return apiError(401, "STREAM_TOKEN_INVALID", "This live-view link is not valid or has expired.");
    }
    if (camera.privacy_mode) {
      return apiError(403, "PRIVACY_MODE", "Privacy mode is on for this camera, so live view is off.");
    }
    // A short network interruption (simulated from the mock tools page).
    if (camera.interrupted_until !== null && camera.interrupted_until > clock.now()) {
      return apiError(503, "STREAM_INTERRUPTED", "The stream was interrupted.");
    }
    const state: GatewayState["state"] =
      camera.health === "ok" ? "live" : camera.health === "no_response" ? "offline" : "error";
    return HttpResponse.json<GatewayState>({ state });
  }),
];
