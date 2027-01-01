import { apiBaseUrl } from "@/lib/config";
import { api, appFetch } from "./index";
import type { GatewayState, StreamSession } from "./types";

/**
 * POST /cameras/{id}/stream-session: a 5-minute live-view token for one camera
 * (LM-01, LM-04). Holds no RTSP URL or credentials.
 */
export async function startStreamSession(cameraId: string): Promise<StreamSession> {
  const s = await api.post<StreamSession>(`/cameras/${encodeURIComponent(cameraId)}/stream-session`);
  // Keep only the contract fields (as pickCamera does for cameras).
  return {
    token: s.token,
    expires_in: s.expires_in,
    expires_at: s.expires_at,
    gateway_url: s.gateway_url,
    protocol: s.protocol,
  };
}

/**
 * The full gateway address. The backend's test-pattern gateway comes as a path on the
 * API server (e.g. /api/v1/gateway/test-pattern/<id>); a full URL (MediaMTX later) is
 * used as it is. No URL parsing: older React Native URL support is incomplete.
 */
export function gatewayAddress(gatewayUrl: string, base: string = apiBaseUrl()): string {
  if (/^https?:\/\//i.test(gatewayUrl)) return gatewayUrl;
  const origin = base.match(/^https?:\/\/[^/]+/i)?.[0] ?? "";
  return `${origin}${gatewayUrl.startsWith("/") ? "" : "/"}${gatewayUrl}`;
}

/** One answer from the gateway heartbeat. */
export type GatewayCheck =
  | { kind: "state"; state: GatewayState["state"] }
  /** The token was refused (expired, or not for this camera or user). */
  | { kind: "unauthorized" }
  /** Privacy mode was switched on. */
  | { kind: "privacy" }
  /** No usable answer: network problem or the gateway is down. */
  | { kind: "lost" };

/**
 * Asks the gateway about the feed, with the stream token (never the user's access
 * token). A refused token here does not sign the user out: the player gets a new one.
 */
export async function checkGateway(session: StreamSession, fetchImpl: typeof fetch = appFetch): Promise<GatewayCheck> {
  try {
    const res = await fetchImpl(`${gatewayAddress(session.gateway_url)}/session`, {
      headers: { Authorization: `Bearer ${session.token}`, Accept: "application/json" },
    });
    if (res.status === 401) return { kind: "unauthorized" };
    if (res.status === 403) return { kind: "privacy" };
    if (!res.ok) return { kind: "lost" };
    const body = (await res.json()) as GatewayState;
    return body.state === "live" || body.state === "offline" || body.state === "error"
      ? { kind: "state", state: body.state }
      : { kind: "lost" };
  } catch {
    return { kind: "lost" };
  }
}
