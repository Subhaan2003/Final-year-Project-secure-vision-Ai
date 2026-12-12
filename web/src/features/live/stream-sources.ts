import { readyFetch } from "@/lib/api/ready";
import { config } from "@/lib/config";
import type { GatewayState, StreamSession } from "@/lib/api/types";
import { startTestPattern } from "./test-pattern";

/**
 * The stream session's gateway address. The backend's test-pattern gateway
 * comes as a path and is reached through the same API address as every other
 * call (on Vercel: this site's /api, forwarded to the backend). A full URL,
 * like the future MediaMTX gateway, is used as it is.
 */
export function gatewayAddress(gatewayUrl: string, apiBaseUrl: string = config.apiBaseUrl): string {
  return new URL(gatewayUrl, apiBaseUrl).toString();
}

/** Everything the player can show (LM-01, LM-05, LM-08). */
export type FeedState =
  | "connecting"
  | "live"
  | "offline"
  | "error"
  | "reconnecting"
  | "privacy"
  | "denied";

export interface SourceEvents {
  onState(state: FeedState): void;
  /** The gateway refused the token (expired or invalid). */
  onUnauthorized(): void;
  /** The gateway says privacy mode was switched on. */
  onPrivacy?(): void;
}

export interface StreamHandle {
  stop(): void;
}

/** How often the player checks the feed with the gateway. */
export const HEARTBEAT_MS = 2000;
/** After this long without the feed, "Reconnecting" becomes "Feed unavailable" (still retrying). */
export const RECONNECT_GIVE_UP_MS = 30_000;

/**
 * Mock gateway source: checks the token and feed state with the mock
 * gateway every HEARTBEAT_MS and plays a local test pattern while "live".
 */
export function startMockSource(
  video: HTMLVideoElement | null,
  session: StreamSession,
  label: string,
  events: SourceEvents,
): StreamHandle {
  let stopped = false;
  let pattern: ReturnType<typeof startTestPattern> = null;
  let lastState: FeedState | null = null;
  let lostSince: number | null = null;

  const show = (state: FeedState) => {
    if (state === "live" && !pattern) {
      pattern = startTestPattern(label);
      if (pattern && video) {
        video.srcObject = pattern.stream;
        void video.play().catch(() => undefined);
      }
    }
    if (state !== "live" && pattern) {
      pattern.stop();
      pattern = null;
      if (video) video.srcObject = null;
    }
    if (state !== lastState) {
      lastState = state;
      events.onState(state);
    }
  };

  /**
   * LM-08: a feed that was playing and drops out shows "Reconnecting" and
   * keeps retrying every heartbeat; it resumes by itself when the gateway
   * answers again. After RECONNECT_GIVE_UP_MS it says "Feed unavailable"
   * but still retries.
   */
  const lost = () => {
    const wasPlaying = lastState === "live" || lastState === "reconnecting" || lostSince !== null;
    if (!wasPlaying) return show("error");
    lostSince ??= Date.now();
    show(Date.now() - lostSince >= RECONNECT_GIVE_UP_MS ? "error" : "reconnecting");
  };

  const check = async () => {
    try {
      const res = await readyFetch(`${gatewayAddress(session.gateway_url)}/session`, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (stopped) return;
      if (res.status === 401) return events.onUnauthorized();
      if (res.status === 403) {
        show("privacy");
        return events.onPrivacy?.();
      }
      if (!res.ok) return lost();
      const body = (await res.json()) as GatewayState;
      if (stopped) return;
      if (body.state === "live") lostSince = null;
      show(body.state);
    } catch {
      // Network blip between the browser and the gateway.
      if (!stopped) lost();
    }
  };

  void check();
  const timer = setInterval(check, HEARTBEAT_MS);
  return {
    stop() {
      stopped = true;
      clearInterval(timer);
      pattern?.stop();
      if (video) video.srcObject = null;
    },
  };
}

/**
 * WebRTC via WHEP (the protocol MediaMTX serves). NOT YET TESTED against
 * MediaMTX — there is no gateway yet. The token is sent as a Bearer header;
 * the browser never sees the camera's RTSP address or credentials.
 */
export function startWhepSource(
  video: HTMLVideoElement | null,
  session: StreamSession,
  events: SourceEvents,
): StreamHandle {
  let stopped = false;
  const pc = new RTCPeerConnection();
  pc.addTransceiver("video", { direction: "recvonly" });
  pc.addTransceiver("audio", { direction: "recvonly" });
  pc.ontrack = (e) => {
    if (video && e.streams[0]) {
      video.srcObject = e.streams[0];
      void video.play().catch(() => undefined);
    }
  };
  pc.onconnectionstatechange = () => {
    if (stopped) return;
    if (pc.connectionState === "connected") events.onState("live");
    else if (pc.connectionState === "disconnected") events.onState("reconnecting");
    else if (pc.connectionState === "failed") events.onState("error");
  };

  (async () => {
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const res = await readyFetch(gatewayAddress(session.gateway_url), {
        method: "POST",
        headers: { "Content-Type": "application/sdp", Authorization: `Bearer ${session.token}` },
        body: offer.sdp,
      });
      if (stopped) return;
      if (res.status === 401 || res.status === 403) return events.onUnauthorized();
      if (!res.ok) return events.onState(res.status === 404 ? "offline" : "error");
      await pc.setRemoteDescription({ type: "answer", sdp: await res.text() });
    } catch {
      if (!stopped) events.onState("error");
    }
  })();

  return {
    stop() {
      stopped = true;
      pc.close();
      if (video) video.srcObject = null;
    },
  };
}
