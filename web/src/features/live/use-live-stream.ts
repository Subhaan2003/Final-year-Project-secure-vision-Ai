"use client";

import { useEffect, useRef, useState } from "react";
import { camerasApi } from "@/lib/api/endpoints/cameras";
import { ApiError } from "@/lib/api/errors";
import type { StreamSession } from "@/lib/api/types";
import { startMockSource, startWhepSource, type FeedState, type StreamHandle } from "./stream-sources";

/**
 * LM-01: gets a short-lived stream session from the API and connects the
 * player to the gateway. The browser never receives the RTSP URL or
 * camera credentials.
 */
export function useLiveStream(cameraId: string, label: string, enabled = true) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<FeedState>("connecting");
  const [protocol, setProtocol] = useState<StreamSession["protocol"] | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let handle: StreamHandle | null = null;
    let cancelled = false;

    const connect = async () => {
      try {
        const session = await camerasApi.streamSession(cameraId);
        if (cancelled) return;
        setProtocol(session.protocol);
        const events = {
          onState: (s: FeedState) => !cancelled && setState(s),
          onUnauthorized: () => !cancelled && setState("denied"),
        };
        handle =
          session.protocol === "mock"
            ? startMockSource(videoRef.current, session, label, events)
            : startWhepSource(videoRef.current, session, events);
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
      handle?.stop();
    };
  }, [cameraId, label, enabled]);

  return { videoRef, state, protocol };
}
