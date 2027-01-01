"use client";

import { useEffect, useRef, useState } from "react";
import { camerasApi } from "@/lib/api/endpoints/cameras";
import { ApiError } from "@/lib/api/errors";
import type { StreamSession } from "@/lib/api/types";
import { config } from "@/lib/config";
import { startHlsSource, startMockSource, type FeedState, type StreamHandle } from "./stream-sources";

/** Renew the 5-minute token this long before it expires. */
export const TOKEN_RENEW_MARGIN_MS = 30_000;
/** Without video, ask the backend again after this long. */
export const ASK_AGAIN_MS = 10_000;

/** Width and height of the picture, as it is shown. */
export interface PictureSize {
  width: number;
  height: number;
}

/** What is missing before there can be video, as the backend says it. */
export function sessionProblem(session: StreamSession): FeedState | null {
  if (session.problem === "machine_offline") return "home_unreachable";
  // Live mode never plays the demo picture, whatever the backend answers.
  const playable = session.protocol === "hls" ? Boolean(session.gateway_url) : config.apiMode === "mock";
  return session.problem || !playable ? "not_set_up" : null;
}

/** The player state for a stream session that the backend refused. */
export function refusedState(error: unknown): FeedState {
  if (!(error instanceof ApiError)) return "error";
  if (error.code === "PRIVACY_MODE") return "privacy";
  return [401, 403, 404].includes(error.status) ? "denied" : "error";
}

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
  const [size, setSize] = useState<PictureSize | null>(null);

  // Cameras can send any shape, and a phone can be turned while it plays.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const measure = () => {
      if (video.videoWidth && video.videoHeight) setSize({ width: video.videoWidth, height: video.videoHeight });
    };
    video.addEventListener("loadedmetadata", measure);
    video.addEventListener("resize", measure);
    return () => {
      video.removeEventListener("loadedmetadata", measure);
      video.removeEventListener("resize", measure);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let handle: StreamHandle | null = null;
    let current: StreamSession | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    let asking = false;
    let askingAgainSoon = false;
    let refusedSinceLastSession = 0;

    const again = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => void connect(), ms);
    };
    const end = (s: FeedState) => {
      handle?.stop();
      handle = null;
      clearTimeout(timer);
      setState(s);
      // Except for "not allowed", it may work again later. Mock mode has always shown one answer.
      if (s !== "denied" && config.apiMode === "live") again(ASK_AGAIN_MS);
    };

    const events = {
      onState: (s: FeedState) => {
        if (cancelled) return;
        if (s === "live") refusedSinceLastSession = 0;
        setState(s);
      },
      onUnauthorized: () => {
        if (cancelled || asking) return;
        refusedSinceLastSession += 1;
        // Expired token: get a new one once; a second refusal is final.
        if (refusedSinceLastSession === 1) void connect();
        else end("denied");
      },
      onPrivacy: () => {
        if (!cancelled) end("privacy");
      },
      onUnreachable: () => {
        if (cancelled || askingAgainSoon) return;
        askingAgainSoon = true;
        again(ASK_AGAIN_MS);
      },
    };

    const connect = async () => {
      if (asking) return;
      asking = true;
      askingAgainSoon = false;
      clearTimeout(timer);
      try {
        const session = await camerasApi.streamSession(cameraId);
        if (cancelled) return;
        const problem = sessionProblem(session);
        if (problem) return end(problem);
        setProtocol(session.protocol);
        if (handle?.renew && current?.gateway_url === session.gateway_url) {
          handle.renew(session); // the video goes on
        } else {
          handle?.stop();
          handle =
            session.protocol === "mock"
              ? startMockSource(videoRef.current, session, label, events)
              : startHlsSource(videoRef.current, session, events);
        }
        current = session;
        again(Math.max(Date.parse(session.expires_at) - Date.now() - TOKEN_RENEW_MARGIN_MS, 1000));
      } catch (error) {
        if (cancelled) return;
        const refused = refusedState(error);
        // Only the backend is away for a moment: a video that plays may go on with its old token.
        if (refused === "error" && handle?.renew) again(ASK_AGAIN_MS / 2);
        else end(refused);
      } finally {
        asking = false;
      }
    };

    // Callers remount the player (key) for a different camera, so the
    // initial "connecting" state is always fresh.
    void connect();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      handle?.stop();
    };
  }, [cameraId, label, enabled]);

  return { videoRef, state, protocol, size };
}
