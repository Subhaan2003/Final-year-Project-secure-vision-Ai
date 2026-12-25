import { ChevronRight, EyeOff, Video, VideoOff } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { Text } from "@/components/ui/text";
import type { Camera } from "@/lib/api/types";
import { formatDateTime, formatRelative } from "@/lib/format";
import { useTheme } from "@/theme/theme";
import { radius, size, space } from "@/theme/tokens";
import { cameraState, CameraStatusBadge, errorReasonText } from "./camera-parts";

/** When the on-premises machine last received video (CM-04), as on the web camera page. */
export function LastSeen({ camera, now }: { camera: Camera; now: number }) {
  if (camera.privacy_mode) {
    return (
      <Text variant="small" tone="muted">
        Live view and AI are off while privacy mode is on.
      </Text>
    );
  }
  if (!camera.last_seen_at) {
    return (
      <Text variant="small" tone="muted">
        Last seen: never
      </Text>
    );
  }
  if (camera.status === "online") {
    return (
      <Text variant="small" tone="muted">
        Last seen: now (streaming)
      </Text>
    );
  }
  return (
    <View>
      <Text variant="small" tone="muted">
        Last seen {formatRelative(camera.last_seen_at, now)}
      </Text>
      <Text variant="mono" tone="muted" style={{ fontSize: 12 }}>
        {formatDateTime(camera.last_seen_at)}
      </Text>
    </View>
  );
}

/**
 * One camera in the list: name, location and property, status badge, last-seen time
 * and the reason when it is not streaming (CM-04, CM-07, CM-09, CM-10).
 * No video here: live view comes with LM-03. `now` is when the list was fetched, so
 * "Last seen 5 minutes ago" matches the data.
 */
export function CameraCard({ camera, now, onPress }: { camera: Camera; now: number; onPress: () => void }) {
  const { color } = useTheme();
  const state = cameraState(camera);
  const Icon = state === "privacy" ? EyeOff : state === "online" ? Video : VideoOff;
  const reason = state !== "privacy" && camera.error_reason ? errorReasonText[camera.error_reason] : null;
  const place = [camera.location_label ?? "No location", camera.property_name].filter(Boolean).join(" · ");

  const statusWord = { online: "Online", offline: "Offline", error: "Error", privacy: "Privacy mode" }[state];
  return (
    <Pressable
      testID={`camera-${camera.id}`}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${camera.name}, ${statusWord}`}
      accessibilityHint="Opens the camera's details"
      style={({ pressed }) => ({
        opacity: pressed ? 0.8 : 1,
        flexDirection: "row",
        gap: space.md,
        padding: space.md,
        backgroundColor: color.surface,
        borderColor: color.border,
        borderWidth: 1,
        borderRadius: radius.card,
      })}
    >
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: radius.control,
          backgroundColor: color.surfaceSunken,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon size={size.icon} strokeWidth={1.5} color={color.textMuted} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <Text variant="label" style={{ fontSize: 15 }} numberOfLines={2}>
              {camera.name}
            </Text>
            <Text variant="small" tone="muted" numberOfLines={2}>
              {place}
            </Text>
          </View>
          <CameraStatusBadge camera={camera} />
        </View>
        <LastSeen camera={camera} now={now} />
        {reason && (
          <View style={{ gap: 2 }}>
            <Text variant="label" tone="danger">
              {reason.title}
            </Text>
            <Text variant="small" tone="muted">
              {reason.help}
            </Text>
          </View>
        )}
      </View>
      <ChevronRight size={20} strokeWidth={1.5} color={color.textMuted} style={{ alignSelf: "center" }} />
    </Pressable>
  );
}
