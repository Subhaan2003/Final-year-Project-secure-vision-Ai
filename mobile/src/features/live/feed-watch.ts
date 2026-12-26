import { checkGateway, type GatewayCheck } from "@/lib/api/live";
import type { StreamSession } from "@/lib/api/types";

/** Everything the player can show (LM-01, LM-05, LM-08), as on the web. */
export type FeedState =
  | "connecting"
  | "live"
  | "offline"
  | "error"
  | "reconnecting"
  | "privacy"
  | "denied"
  /** The stream is not the test pattern and this app cannot play it yet (MediaMTX not set up). */
  | "unsupported";

export interface FeedEvents {
  onState(state: FeedState): void;
  /** The gateway refused the token (expired or invalid). */
  onUnauthorized(): void;
  /** The gateway says privacy mode was switched on. */
  onPrivacy(): void;
}

export interface FeedHandle {
  stop(): void;
}

/** How often the player checks the feed with the gateway (same as web). */
export const HEARTBEAT_MS = 2000;
/** After this long without the feed, "Reconnecting" becomes "Feed unavailable" (still retrying). */
export const RECONNECT_GIVE_UP_MS = 30_000;

export interface FeedDeps {
  check: (session: StreamSession) => Promise<GatewayCheck>;
  now: () => number;
}

const defaultDeps: FeedDeps = { check: (s) => checkGateway(s), now: () => Date.now() };

/**
 * Test-pattern feed: checks the token and feed state with the gateway every
 * HEARTBEAT_MS (web/src/features/live/stream-sources.ts startMockSource).
 *
 * LM-08: a feed that was playing and drops out shows "Reconnecting" and keeps
 * retrying every heartbeat; it resumes by itself when the gateway answers again.
 * After RECONNECT_GIVE_UP_MS it says "Feed unavailable" but still retries.
 */
export function watchFeed(session: StreamSession, events: FeedEvents, deps: FeedDeps = defaultDeps): FeedHandle {
  let stopped = false;
  let lastState: FeedState | null = null;
  let lostSince: number | null = null;

  const show = (state: FeedState) => {
    if (state !== lastState) {
      lastState = state;
      events.onState(state);
    }
  };

  const lost = () => {
    const wasPlaying = lastState === "live" || lastState === "reconnecting" || lostSince !== null;
    if (!wasPlaying) return show("error");
    lostSince ??= deps.now();
    show(deps.now() - lostSince >= RECONNECT_GIVE_UP_MS ? "error" : "reconnecting");
  };

  const check = async () => {
    const answer = await deps.check(session);
    if (stopped) return;
    if (answer.kind === "unauthorized") return events.onUnauthorized();
    if (answer.kind === "privacy") {
      show("privacy");
      return events.onPrivacy();
    }
    if (answer.kind === "lost") return lost();
    if (answer.state === "live") lostSince = null;
    show(answer.state);
  };

  void check();
  const timer = setInterval(() => void check(), HEARTBEAT_MS);
  return {
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
