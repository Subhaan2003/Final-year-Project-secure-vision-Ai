"use client";

import { CircleX, ExternalLink, EyeOff, HousePlug, Lock, Maximize, Minimize, MonitorX, Settings, Users, VideoOff } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/spinner";
import { StatusBadge } from "@/components/ui/status-badge";
import { errorReasonText, unsupportedCodecText } from "@/features/cameras/camera-parts";
import type { CameraErrorReason } from "@/lib/api/types";
import type { FeedState } from "./stream-sources";
import { useLiveStream, type PictureSize } from "./use-live-stream";

const overlays: Partial<Record<FeedState, { icon: ReactNode; title: string; text: string }>> = {
  offline: {
    icon: <VideoOff className="size-7 text-neutral" aria-hidden="true" />,
    title: "Camera offline",
    text: "The camera is not responding. Other cameras are not affected.",
  },
  error: {
    icon: <CircleX className="size-7 text-danger" aria-hidden="true" />,
    title: "Feed unavailable",
    text: "The camera could not be streamed. Open the camera page to see why.",
  },
  privacy: {
    icon: <EyeOff className="size-7 text-warning" aria-hidden="true" />,
    title: "Privacy mode is on",
    text: "Live view is off for this camera until privacy mode is turned off.",
  },
  denied: {
    icon: <Lock className="size-7 text-danger" aria-hidden="true" />,
    title: "Not allowed",
    text: "You cannot open this feed.",
  },
  home_unreachable: {
    icon: <HousePlug className="size-7 text-neutral" aria-hidden="true" />,
    title: "The computer at home cannot be reached",
    text: "Check that it is on, connected to the internet, and that the camera service runs. If your browser asks for access to the local network, allow it.",
  },
  not_set_up: {
    icon: <Settings className="size-7 text-neutral" aria-hidden="true" />,
    title: "Live video is not ready",
    text: "The computer at home does not offer live video at the moment. The status of its camera service says what is missing.",
  },
  too_many_viewers: {
    icon: <Users className="size-7 text-warning" aria-hidden="true" />,
    title: "Too many viewers",
    text: "The computer at home already sends video to as many people as it can. This one starts by itself when someone stops watching.",
  },
  too_many_cameras: {
    icon: <Users className="size-7 text-warning" aria-hidden="true" />,
    title: "Too many cameras at once",
    text: "The computer at home already plays as many cameras as it can. This one starts by itself when another one is closed.",
  },
  refused: {
    icon: <CircleX className="size-7 text-danger" aria-hidden="true" />,
    title: "The camera sends no live video",
    text: "It answers, but does not allow another connection. Close other apps that use this camera. We keep trying.",
  },
  unsupported: {
    icon: <MonitorX className="size-7 text-danger" aria-hidden="true" />,
    title: "This browser cannot play the video",
    text: "Use a current version of Chrome, Edge, Firefox or Safari.",
  },
};

const badgeFor: Partial<Record<FeedState, ReactNode>> = {
  live: <StatusBadge kind="online" label="Live" />,
  reconnecting: <StatusBadge kind="reconnecting" />,
  offline: <StatusBadge kind="offline" />,
  error: <StatusBadge kind="error" />,
  privacy: <StatusBadge kind="privacy" />,
  refused: <StatusBadge kind="error" />,
};

/** Ticking clock for the tile overlay (Geist Mono). */
function LiveClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  if (!now) return null;
  return (
    <time dateTime={now.toISOString()} className="font-mono text-xs tabular-nums">
      {now.toLocaleTimeString()}
    </time>
  );
}

/** The demo picture of mock mode is 16:9. */
const DEMO_SIZE: PictureSize = { width: 16, height: 9 };

const iconButton = "rounded-[var(--radius-button)] p-1.5 text-current hover:bg-current/15";

/**
 * One camera feed (DESIGN.md video tile). Plays the real video from the computer at home; in mock mode the
 * same element shows a local demo picture. The whole picture is always visible, also of an upright camera.
 */
export function LivePlayer({
  cameraId,
  name,
  location,
  privacy = false,
  reason,
  unsupportedCodec,
  drawOver,
}: {
  cameraId: string;
  name: string;
  location?: string | null;
  privacy?: boolean;
  /** Why the camera is offline (CM-10), when the camera data says so. */
  reason?: CameraErrorReason | null;
  /** The camera's video format, when it is not H.264. */
  unsupportedCodec?: string | null;
  /** Something drawn exactly over the picture while it plays, e.g. zones. */
  drawOver?: (size: PictureSize) => ReactNode;
}) {
  // Privacy-mode cameras never request a stream at all (CM-09).
  const { videoRef, state: streamState, protocol, size } = useLiveStream(cameraId, name, !privacy);
  const state: FeedState = privacy ? "privacy" : streamState;
  const why =
    state === "offline" && reason
      ? errorReasonText[reason]
      : state === "error" && unsupportedCodec
        ? unsupportedCodecText(unsupportedCodec)
        : null;
  const overlay = overlays[state];
  const showsVideo = state === "live" || state === "reconnecting";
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
      className="group relative flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface-sunken"
      aria-label={`Live feed: ${name}`}
      data-feed-state={state}
    >
      <div className={`relative ${fullScreen ? "min-h-0 flex-1" : "aspect-video"} ${showsVideo ? "bg-video-bars" : ""}`}>
        <video
          ref={videoRef}
          className="absolute inset-0 size-full object-contain"
          muted
          playsInline
          aria-hidden={state !== "live"}
        />
        {showsVideo && drawOver?.(size ?? DEMO_SIZE)}

        {state === "connecting" && (
          <div role="status" className="absolute inset-0 p-4 pb-16">
            <span className="sr-only">Connecting…</span>
            <Skeleton className="size-full rounded-[var(--radius-button)]" />
          </div>
        )}

        {overlay && (
          <div
            role="status"
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 pb-10 text-center"
          >
            {overlay.icon}
            <p className="font-medium text-text">{overlay.title}</p>
            <p className="text-sm text-text-muted">{why ? `${why.title}. ${why.help}` : overlay.text}</p>
          </div>
        )}

        {state === "reconnecting" && (
          <div role="status" className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-center">
            <span className="rounded-full bg-surface px-3 py-1.5 text-sm text-text">Reconnecting…</span>
          </div>
        )}

        {/* Top-left: status badge on a solid backing so it stays readable over video. */}
        {badgeFor[state] && <div className="absolute top-3 left-3 rounded-full bg-surface">{badgeFor[state]}</div>}
        {protocol === "mock" && state === "live" && (
          <span className="absolute top-3 right-3 rounded-full bg-video-scrim px-2 py-0.5 text-[11px] font-medium text-on-video">
            Demo video
          </span>
        )}

        {/* Bottom: name, location and time; on a scrim only while video shows (readability only). */}
        <figcaption
          className={`absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 px-4 pt-8 pb-3 ${
            showsVideo ? "bg-gradient-to-t from-video-scrim to-transparent text-on-video" : "text-text"
          }`}
        >
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-medium">{name}</span>
            <span className="flex items-center gap-2 text-xs">
              {location && <span className="truncate">{location}</span>}
              {state === "live" && <LiveClock />}
            </span>
          </span>
          <span className="tile-actions flex shrink-0 gap-1">
            <Link
              href={`/homeowner/cameras/${cameraId}`}
              className={iconButton}
              aria-label={`Open camera details: ${name}`}
              title="Open camera details"
            >
              <ExternalLink className="size-[18px]" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={toggleFullScreen}
              className={iconButton}
              aria-label={fullScreen ? `Exit full screen: ${name}` : `Full screen: ${name}`}
              title={fullScreen ? "Exit full screen (Esc)" : "Full screen"}
            >
              {fullScreen ? (
                <Minimize className="size-[18px]" aria-hidden="true" />
              ) : (
                <Maximize className="size-[18px]" aria-hidden="true" />
              )}
            </button>
          </span>
        </figcaption>
      </div>
    </figure>
  );
}
