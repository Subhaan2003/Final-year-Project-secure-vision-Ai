"use client";

import { CircleX, EyeOff, Lock, Maximize, Minimize, VideoOff } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Spinner } from "@/components/ui/spinner";
import { StatusBadge } from "@/components/ui/status-badge";
import type { FeedState } from "./stream-sources";
import { useLiveStream } from "./use-live-stream";

const overlays: Partial<Record<FeedState, { icon: ReactNode; title: string; text: string }>> = {
  offline: {
    icon: <VideoOff className="size-8 text-offline" aria-hidden="true" />,
    title: "Camera offline",
    text: "The camera is not responding. Other cameras are not affected.",
  },
  error: {
    icon: <CircleX className="size-8 text-danger" aria-hidden="true" />,
    title: "Feed unavailable",
    text: "The camera could not be streamed. Open the camera page to see why.",
  },
  privacy: {
    icon: <EyeOff className="size-8 text-warning" aria-hidden="true" />,
    title: "Privacy mode is on",
    text: "Live view is off for this camera until privacy mode is turned off.",
  },
  denied: {
    icon: <Lock className="size-8 text-danger" aria-hidden="true" />,
    title: "Not allowed",
    text: "You cannot open this feed.",
  },
};

/**
 * One camera feed (PID03 tile). Plays the gateway stream in a <video>; in
 * mock mode the same element shows a labelled local test pattern.
 */
export function LivePlayer({
  cameraId,
  name,
  location,
  privacy = false,
}: {
  cameraId: string;
  name: string;
  location?: string | null;
  privacy?: boolean;
}) {
  // Privacy-mode cameras never request a stream at all (CM-09).
  const { videoRef, state: streamState, protocol } = useLiveStream(cameraId, name, !privacy);
  const state: FeedState = privacy ? "privacy" : streamState;
  const overlay = overlays[state];
  const frameRef = useRef<HTMLElement>(null);
  const [fullScreen, setFullScreen] = useState(false);

  // LM-07: the browser handles Esc; we follow its full-screen state.
  useEffect(() => {
    const onChange = () => setFullScreen(document.fullscreenElement === frameRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  function toggleFullScreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void frameRef.current?.requestFullscreen?.();
  }

  return (
    <figure
      ref={frameRef}
      className="flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface"
      aria-label={`Live feed: ${name}`}
      data-feed-state={state}
    >
      <div className={`relative bg-canvas ${fullScreen ? "min-h-0 flex-1" : "aspect-video"}`}>
        <video
          ref={videoRef}
          className={`size-full ${fullScreen ? "object-contain" : "object-cover"}`}
          muted
          playsInline
          aria-hidden={state !== "live"}
        />
        {/* Solid backing keeps badge text readable over bright video. */}
        <div className="absolute top-3 left-3 flex gap-2">
          {state === "live" && (
            <span className="rounded-full bg-canvas">
              <StatusBadge kind="online" label="Live" />
            </span>
          )}
          {state === "reconnecting" && (
            <span className="rounded-full bg-canvas">
              <StatusBadge kind="reconnecting" />
            </span>
          )}
        </div>
        {protocol === "mock" && state === "live" && (
          <span className="absolute top-3 right-3 rounded-[var(--radius-button)] border border-warning/60 bg-canvas px-2 py-0.5 text-xs font-medium text-ink">
            Mock feed
          </span>
        )}
        {state === "connecting" && (
          <div role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted">
            <Spinner />
            Connecting…
          </div>
        )}
        {state === "reconnecting" && (
          <div role="status" className="absolute inset-x-0 bottom-3 flex justify-center">
            <span className="flex items-center gap-2 rounded-[var(--radius-button)] bg-canvas/85 px-3 py-1.5 text-sm text-ink">
              <Spinner className="size-4" />
              Reconnecting…
            </span>
          </div>
        )}
        {overlay && (
          <div
            role="status"
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-canvas/90 px-6 text-center"
          >
            {overlay.icon}
            <p className="font-medium text-ink">{overlay.title}</p>
            <p className="text-sm text-muted">{overlay.text}</p>
          </div>
        )}
      </div>
      <figcaption className="flex items-center justify-between gap-2 bg-canvas px-4 py-2.5 text-sm">
        <span className="min-w-0 truncate font-medium text-ink">
          {name}
          {location && <span className="ml-2 text-xs font-normal text-muted">{location}</span>}
        </span>
        <button
          type="button"
          onClick={toggleFullScreen}
          className="rounded-[var(--radius-button)] p-1.5 text-muted hover:bg-raised hover:text-ink"
          aria-label={fullScreen ? `Exit full screen: ${name}` : `Full screen: ${name}`}
          title={fullScreen ? "Exit full screen (Esc)" : "Full screen"}
        >
          {fullScreen ? <Minimize className="size-4" aria-hidden="true" /> : <Maximize className="size-4" aria-hidden="true" />}
        </button>
      </figcaption>
    </figure>
  );
}
