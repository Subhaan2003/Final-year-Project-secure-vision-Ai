import { CircleX, Lock, Maximize, Minimize, MonitorX, VideoOff, EyeOff, type LucideIcon } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { StatusBadge, type StatusKind } from "@/components/ui/status-badge";
import { Text } from "@/components/ui/text";
import type { Camera } from "@/lib/api/types";
import { useTheme } from "@/theme/theme";
import { radius, size, space } from "@/theme/tokens";
import type { FeedState } from "./feed-watch";
import { TestPattern } from "./test-pattern";
import { useLiveStream } from "./use-live-stream";

type Tone = "neutral" | "danger" | "warning";

/** The same messages as the web player (web/src/features/live/live-player.tsx). */
const overlays: Partial<Record<FeedState, { Icon: LucideIcon; tone: Tone; title: string; text: string }>> = {
  offline: {
    Icon: VideoOff,
    tone: "neutral",
    title: "Camera offline",
    text: "The camera is not responding. Other cameras are not affected.",
  },
  error: {
    Icon: CircleX,
    tone: "danger",
    title: "Feed unavailable",
    text: "The camera could not be streamed. Open the camera to see why.",
  },
  privacy: {
    Icon: EyeOff,
    tone: "warning",
    title: "Privacy mode is on",
    text: "Live view is off for this camera until privacy mode is turned off.",
  },
  denied: { Icon: Lock, tone: "danger", title: "Not allowed", text: "You cannot open this feed." },
  unsupported: {
    Icon: MonitorX,
    tone: "neutral",
    title: "Video not available in the app yet",
    text: "This stream type cannot be played on the phone yet.",
  },
};

const badgeFor: Partial<Record<FeedState, StatusKind>> = {
  live: "live",
  reconnecting: "reconnecting",
  offline: "offline",
  error: "error",
  privacy: "privacy",
};

/** Ticking clock on the tile (Geist Mono), as on the web. */
function LiveClock({ color }: { color: string }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  if (!now) return null;
  return (
    <Text variant="mono" style={{ fontSize: 12, color }}>
      {now.toLocaleTimeString()}
    </Text>
  );
}

export interface LivePlayerProps {
  camera: Pick<Camera, "id" | "name" | "location_label" | "privacy_mode">;
  /** tile: 16:9 card in a list or grid. full: fills the screen (LM-07). */
  variant?: "tile" | "full";
  /** Small tiles (2x2 grid) leave out the longer texts. */
  compact?: boolean;
  /** False while the screen is hidden, so no stream runs in the background. */
  active?: boolean;
  onFullScreen?: () => void;
  onExitFullScreen?: () => void;
}

/**
 * One camera feed (DESIGN.md 10.6 video tile). Shows the gateway's test pattern until
 * MediaMTX is set up; each player is independent, so one failing feed does not affect
 * the others (LM-05). Privacy-mode cameras never request a stream (CM-09).
 */
export function LivePlayer({
  camera,
  variant = "tile",
  compact = false,
  active = true,
  onFullScreen,
  onExitFullScreen,
}: LivePlayerProps) {
  const { color } = useTheme();
  const { state: streamState, protocol } = useLiveStream(camera.id, active && !camera.privacy_mode);
  const state: FeedState = camera.privacy_mode ? "privacy" : streamState;
  const overlay = overlays[state];
  const badge = badgeFor[state];
  const showsVideo = state === "live" || state === "reconnecting";
  const full = variant === "full";
  const captionColor = showsVideo ? color.onVideo : color.text;
  const statusWord = overlay?.title ?? (state === "connecting" ? "Connecting" : state === "live" ? "Live" : "Reconnecting");

  return (
    <View
      testID={`live-${camera.id}`}
      accessibilityLabel={`Live feed: ${camera.name}, ${statusWord}`}
      style={{
        overflow: "hidden",
        backgroundColor: color.surfaceSunken,
        borderRadius: full ? 0 : radius.card,
        borderWidth: full ? 0 : 1,
        borderColor: color.border,
        ...(full ? { flex: 1 } : { aspectRatio: 16 / 9, width: "100%" }),
      }}
    >
      {showsVideo && <TestPattern />}

      {state === "connecting" && (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator accessibilityLabel="Connecting" color={color.textMuted} />
        </View>
      )}

      {overlay && (
        <View
          accessibilityRole="text"
          style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: space.xs, padding: space.md, paddingBottom: 40 }}
        >
          <overlay.Icon size={compact ? 22 : 28} strokeWidth={1.5} color={color[overlay.tone]} />
          <Text variant="label" style={{ textAlign: "center" }}>
            {overlay.title}
          </Text>
          {!compact && (
            <Text variant="small" tone="muted" style={{ textAlign: "center" }}>
              {overlay.text}
            </Text>
          )}
        </View>
      )}

      {state === "reconnecting" && (
        <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, alignItems: "center", justifyContent: "center" }}>
          <View style={{ backgroundColor: color.surface, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 6 }}>
            <Text variant="small">Reconnecting…</Text>
          </View>
        </View>
      )}

      {/* Top-left: status badge on a solid backing so it stays readable over video. */}
      {badge && (
        <View style={{ position: "absolute", top: space.sm, left: space.sm, backgroundColor: color.surface, borderRadius: radius.pill }}>
          <StatusBadge kind={badge} />
        </View>
      )}
      {protocol === "mock" && state === "live" && (
        <View
          style={{
            position: "absolute",
            top: space.sm,
            right: space.sm,
            backgroundColor: color.videoScrim,
            borderRadius: radius.pill,
            paddingHorizontal: space.sm,
            paddingVertical: 2,
          }}
        >
          <Text variant="label" style={{ fontSize: 12, lineHeight: 16, color: color.onVideo }}>
            Demo video
          </Text>
        </View>
      )}

      {/* Bottom: name, location and time; on a scrim only while video shows. */}
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          flexDirection: "row",
          alignItems: "flex-end",
          gap: space.sm,
          paddingHorizontal: space.md,
          paddingVertical: space.sm,
          backgroundColor: showsVideo ? color.videoScrim : "transparent",
        }}
      >
        <View style={{ flex: 1 }}>
          <Text variant="label" numberOfLines={1} style={{ fontSize: compact ? 13 : 15, color: captionColor }}>
            {camera.name}
          </Text>
          <View style={{ flexDirection: "row", gap: space.sm }}>
            {camera.location_label && !compact && (
              <Text variant="small" numberOfLines={1} style={{ fontSize: 12, color: captionColor }}>
                {camera.location_label}
              </Text>
            )}
            {state === "live" && <LiveClock color={captionColor} />}
          </View>
        </View>
        {(onFullScreen || onExitFullScreen) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={full ? `Exit full screen: ${camera.name}` : `Full screen: ${camera.name}`}
            onPress={full ? onExitFullScreen : onFullScreen}
            hitSlop={8}
            style={({ pressed }) => ({
              minWidth: size.touchTarget,
              minHeight: size.touchTarget,
              alignItems: "center",
              justifyContent: "center",
              opacity: pressed ? 0.7 : 1,
            })}
          >
            {full ? (
              <Minimize size={size.icon} strokeWidth={1.5} color={captionColor} />
            ) : (
              <Maximize size={compact ? 18 : size.icon} strokeWidth={1.5} color={captionColor} />
            )}
          </Pressable>
        )}
      </View>
    </View>
  );
}
