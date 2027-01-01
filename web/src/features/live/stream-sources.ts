import type Hls from "hls.js";
import { readyFetch } from "@/lib/api/ready";
import type { GatewayState, StreamSession } from "@/lib/api/types";
import { startTestPattern } from "./test-pattern";

/** Everything the player can show (LM-01, LM-05, LM-08). */
export type FeedState =
  | "connecting"
  | "live"
  | "offline"
  | "error"
  | "reconnecting"
  | "privacy"
  | "denied"
  /** The computer at home is off, or cannot be reached from this browser. */
  | "home_unreachable"
  /** The computer at home runs, but live video is not set up on it. */
  | "not_set_up"
  | "too_many_viewers"
  | "too_many_cameras"
  /** The camera works, but does not give live video a connection of its own. */
  | "refused"
  /** This browser cannot play the video. */
  | "unsupported";

export interface SourceEvents {
  onState(state: FeedState): void;
  /** The gateway refused the token (expired or invalid). */
  onUnauthorized(): void;
  /** The gateway says privacy mode was switched on. */
  onPrivacy?(): void;
  /** The gateway cannot be reached for a while: ask the backend again where the video is. */
  onUnreachable?(): void;
}

export interface StreamHandle {
  stop(): void;
  /** Goes on with a new token, without interrupting the video. */
  renew?(session: StreamSession): void;
}

/** How often the player checks the feed with the gateway. */
export const HEARTBEAT_MS = 2000;
/** After this long without the feed, "Reconnecting" becomes "Feed unavailable" (still retrying). */
export const RECONNECT_GIVE_UP_MS = 30_000;
/** A picture that stands still for this long counts as interrupted; after the second time the player starts again. */
const STUCK_MS = 5000;
const STUCK_RESTART_MS = 12_000;
/** One question to the gateway may take this long. */
const ANSWER_TIMEOUT_MS = 10_000;

const PROBLEMS: Record<string, FeedState> = {
  TOO_MANY_VIEWERS: "too_many_viewers",
  TOO_MANY_CAMERAS: "too_many_cameras",
};

/** Remembers how long a feed that was playing has been gone (LM-08). */
function outage() {
  let since: number | null = null;
  return {
    over: () => void (since = null),
    /** "Reconnecting" at first, `finally` after RECONNECT_GIVE_UP_MS. */
    state: (then: FeedState): FeedState => {
      since ??= Date.now();
      return Date.now() - since >= RECONNECT_GIVE_UP_MS ? then : "reconnecting";
    },
    started: () => since !== null,
  };
}

/**
 * Mock gateway source (mock mode only): checks the token and feed state with the
 * mock gateway every HEARTBEAT_MS and plays a local test pattern while "live".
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
  const gone = outage();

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
   * answers again.
   */
  const lost = () => {
    const wasPlaying = lastState === "live" || lastState === "reconnecting" || gone.started();
    show(wasPlaying ? gone.state("error") : "error");
  };

  const check = async () => {
    try {
      const res = await readyFetch(`${session.gateway_url}/session`, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (stopped) return;
      if (res.status === 401) return events.onUnauthorized();
      if (res.status === 403) {
        show("privacy");
        return events.onPrivacy?.();
      }
      if (!res.ok) return lost();
      const body = (await res.json()) as { state: "live" | "offline" | "error" };
      if (stopped) return;
      if (body.state === "live") gone.over();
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
 * Real video (HLS) from the computer at home. Every HEARTBEAT_MS it asks the gate for the state, which also
 * tells the gate that somebody is watching. While the gate says "live", hls.js plays the video. The token goes
 * in a header with every request, never in an address; the browser never sees the camera's address or password.
 */
export function startHlsSource(
  video: HTMLVideoElement | null,
  first: StreamSession,
  events: SourceEvents,
): StreamHandle {
  let session = first;
  let stopped = false;
  let player: Hls | null = null;
  let loading = false;
  let cannotPlay = false;
  let repaired = false;
  let lastState: FeedState | null = null;
  let played = false;
  let position = 0;
  let movedAt = 0;
  const startedAt = Date.now();
  const gone = outage();
  const stopping = new AbortController();

  const show = (state: FeedState) => {
    if (state === lastState) return;
    lastState = state;
    events.onState(state);
  };
  /** No video now: "Connecting" before the first picture, or "Reconnecting" after it; if it takes long, `reason`. */
  const interrupted = (reason: FeedState) => {
    if (played) show(gone.state(reason));
    else show(Date.now() - startedAt >= RECONNECT_GIVE_UP_MS ? reason : "connecting");
  };

  const closePlayer = () => {
    player?.destroy();
    player = null;
  };

  const openPlayer = async () => {
    if (player || loading || !video) return;
    loading = true;
    try {
      const { default: HlsPlayer } = await import("hls.js");
      if (stopped) return;
      if (!HlsPlayer.isSupported()) {
        cannotPlay = true;
        return show("unsupported");
      }
      const hls = new HlsPlayer({
        // Close to the camera, but with one piece in reserve for a slow moment.
        liveSyncDurationCount: 2,
        liveMaxLatencyDurationCount: 6,
        maxLiveSyncPlaybackRate: 1.25,
        backBufferLength: 10,
        xhrSetup: (xhr, url) => {
          xhr.open("GET", url, true);
          xhr.setRequestHeader("Authorization", `Bearer ${session.token}`);
        },
      });
      hls.on(HlsPlayer.Events.ERROR, (_, data) => {
        if (!data.fatal || stopped || player !== hls) return;
        if (data.details === HlsPlayer.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR) {
          cannotPlay = true;
          closePlayer();
          show("unsupported");
        } else if (data.type === HlsPlayer.ErrorTypes.MEDIA_ERROR && !repaired) {
          repaired = true;
          hls.recoverMediaError();
        } else {
          closePlayer(); // the next check finds out why, and opens it again if there is video
        }
      });
      player = hls;
      repaired = false;
      movedAt = Date.now();
      hls.loadSource(`${session.gateway_url}/video.m3u8`);
      hls.attachMedia(video);
      void video.play().catch(() => undefined);
    } catch {
      // The player itself could not be loaded; the next check tries again.
    } finally {
      loading = false;
    }
  };

  const onTime = () => {
    // A readyState of 3 or more: there really is a picture, not only a jump to another time.
    if (!video || !player || video.readyState < 3 || video.currentTime === position) return;
    position = video.currentTime;
    movedAt = Date.now();
    played = true;
    gone.over();
    show("live");
  };

  /** The gate says there is video; does it also move on the screen? */
  const watchPicture = () => {
    const still = Date.now() - movedAt;
    if (!player) void openPlayer();
    else if (video?.paused) void video.play().catch(() => undefined);
    if (player && still >= STUCK_RESTART_MS) closePlayer();
    if (!player || still >= STUCK_MS) interrupted("error");
  };

  const check = async () => {
    if (cannotPlay) return;
    let res: Response;
    try {
      res = await fetch(`${session.gateway_url}/session`, {
        headers: { Authorization: `Bearer ${session.token}` },
        cache: "no-store",
        signal: AbortSignal.any([stopping.signal, AbortSignal.timeout(ANSWER_TIMEOUT_MS)]),
      });
    } catch {
      if (stopped) return;
      // The video may go on for a moment from what is already loaded.
      if (played && lastState === "live" && Date.now() - movedAt < STUCK_MS) return;
      const state = played ? gone.state("home_unreachable") : "home_unreachable";
      show(state);
      if (state === "home_unreachable") {
        closePlayer();
        events.onUnreachable?.();
      }
      return;
    }
    if (stopped) return;
    if (res.status === 401) return events.onUnauthorized();
    const body = (await res.json().catch(() => ({}))) as Partial<GatewayState> & { error?: { code?: string } };
    if (stopped) return;
    const code = body.error?.code ?? "";
    if (code === "PRIVACY_MODE") {
      closePlayer();
      show("privacy");
      return events.onPrivacy?.();
    }
    if (res.ok && body.state === "live") return watchPicture();
    closePlayer();
    if (res.ok && body.state && body.state !== "starting") return show(body.state);
    if (PROBLEMS[code]) return show(PROBLEMS[code]);
    // Something else answers there, or the gate does not accept this web address.
    if (res.status < 500 && !res.ok) return show("not_set_up");
    interrupted("error");
  };

  video?.addEventListener("timeupdate", onTime);
  let busy = false;
  const checkOnce = async () => {
    if (busy) return;
    busy = true;
    await check().finally(() => (busy = false));
  };
  void checkOnce();
  const timer = setInterval(() => void checkOnce(), HEARTBEAT_MS);
  return {
    renew(next) {
      session = next;
    },
    stop() {
      stopped = true;
      stopping.abort();
      clearInterval(timer);
      video?.removeEventListener("timeupdate", onTime);
      closePlayer();
    },
  };
}
