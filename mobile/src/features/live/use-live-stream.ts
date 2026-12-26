import { useEffect, useState } from "react";
import { ApiError } from "@/lib/api/errors";
import { startStreamSession } from "@/lib/api/live";
import type { StreamSession } from "@/lib/api/types";
import { watchFeed, type FeedHandle, type FeedState } from "./feed-watch";

/** Renew the 5-minute token this long before it expires (same as web). */
export const TOKEN_RENEW_MARGIN_MS = 30_000;

/**
 * LM-01 / LM-04: gets a short-lived stream session from the API and watches the feed.
 * Renews the token before it expires and once more if the gateway refuses it; a second
 * refusal means "not allowed". The app never receives the RTSP URL or credentials.
 * `enabled` is false in privacy mode and while the screen is not shown.
 */
export function useLiveStream(cameraId: string, enabled = true) {
  const [state, setState] = useState<FeedState>("connecting");
  const [protocol, setProtocol] = useState<StreamSession["protocol"] | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let handle: FeedHandle | null = null;
    let renewTimer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    let refusedSinceLastSession = 0;

    const connect = async () => {
      handle?.stop();
      clearTimeout(renewTimer);
      try {
        const session = await startStreamSession(cameraId);
        if (cancelled) return;
        setProtocol(session.protocol);
        if (session.protocol !== "mock") {
          // Real video (MediaMTX) is not set up yet, and the app cannot play it.
          setState("unsupported");
          return;
        }
        handle = watchFeed(session, {
          onState: (s) => {
            if (cancelled) return;
            if (s === "live") refusedSinceLastSession = 0;
            setState(s);
          },
          onUnauthorized: () => {
            if (cancelled) return;
            refusedSinceLastSession += 1;
            // Expired token: get a new one once; a second refusal is final.
            if (refusedSinceLastSession === 1) void connect();
            else {
              handle?.stop();
              setState("denied");
            }
          },
          onPrivacy: () => {
            if (cancelled) return;
            handle?.stop();
            setState("privacy");
          },
        });
        const renewIn = Date.parse(session.expires_at) - Date.now() - TOKEN_RENEW_MARGIN_MS;
        renewTimer = setTimeout(() => void connect(), Math.max(renewIn, 1000));
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.code === "PRIVACY_MODE") setState("privacy");
        else if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404)) {
          setState("denied");
        } else setState("error");
      }
    };

    void connect();
    return () => {
      cancelled = true;
      clearTimeout(renewTimer);
      handle?.stop();
    };
  }, [cameraId, enabled]);

  return { state, protocol };
}
