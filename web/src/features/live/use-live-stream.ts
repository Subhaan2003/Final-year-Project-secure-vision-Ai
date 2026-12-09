"use client";

import { useEffect, useRef, useState } from "react";
import { camerasApi } from "@/lib/api/endpoints/cameras";
import { ApiError } from "@/lib/api/errors";
import type { StreamSession } from "@/lib/api/types";
import { startMockSource, startWhepSource, type FeedState, type StreamHandle } from "./stream-sources";

/** Renew the 5-minute token this long before it expires. */
export const TOKEN_RENEW_MARGIN_MS = 30_000;

/**
 * LM-01 / LM-04: gets a short-lived stream session from the API and connects
 * the player to the gateway. Renews the token before it expires and once
 * more if the gateway refuses it; a second refusal means "not allowed".
 * The browser never receives the RTSP URL or camera credentials.
 */
export function useLiveStream(cameraId: string, label: string, enabled = true) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<FeedState>("connecting");
  const [protocol, setProtocol] = useState<StreamSession["protocol"] | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let handle: StreamHandle | null = null;
    let renewTimer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    let refusedSinceLastSession = 0;

    const connect = async () => {
      handle?.stop();
      clearTimeout(renewTimer);
      try {
        const session = await camerasApi.streamSession(cameraId);
        if (cancelled) return;
        setProtocol(session.protocol);
        const events = {
          onState: (s: FeedState) => {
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
        };
        handle =
          session.protocol === "mock"
            ? startMockSource(videoRef.current, session, label, events)
            : startWhepSource(videoRef.current, session, events);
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

    // Callers remount the player (key) for a different camera, so the
    // initial "connecting" state is always fresh.
    void connect();
    return () => {
      cancelled = true;
      clearTimeout(renewTimer);
      handle?.stop();
    };
  }, [cameraId, label, enabled]);

  return { videoRef, state, protocol };
}
