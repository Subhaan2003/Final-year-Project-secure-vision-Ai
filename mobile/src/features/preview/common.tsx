import { CircleCheck, CircleDot, CircleX, type LucideIcon } from "lucide-react-native";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/ui/text";
import { ToneBadge, type Tone } from "@/components/ui/status-badge";
import { listCameras } from "@/lib/api/cameras";
import type { PipelineStatus, ZoneKind } from "@/lib/api/preview-types";
import { useTheme } from "@/theme/theme";
import { radius, space } from "@/theme/tokens";
import { camerasQueryKey } from "@/features/cameras/cameras-list";

/**
 * Small "Preview" chip on every preview screen (as on the web), so nobody mistakes a
 * clickable preview (demo data kept on the phone) for a finished feature.
 */
export function PreviewChip() {
  const { color } = useTheme();
  return (
    <View
      style={{
        alignSelf: "flex-start",
        borderWidth: 1,
        borderColor: color.border,
        borderRadius: radius.pill,
        paddingHorizontal: space.sm,
        paddingVertical: 2,
      }}
    >
      <Text variant="label" tone="muted" style={{ fontSize: 12, lineHeight: 16 }}>
        Preview
      </Text>
    </View>
  );
}

/** Top of a preview screen: the Preview chip and the page description (the header bar shows the title). */
export function PreviewIntro({ description }: { description: string }) {
  return (
    <View style={{ gap: space.sm }}>
      <PreviewChip />
      <Text tone="muted">{description}</Text>
    </View>
  );
}

/** The Homeowner's cameras (same cache entry as the Cameras tab). */
export const camerasQuery = { queryKey: camerasQueryKey, queryFn: () => listCameras() };

/** A row of pill choices (radio group), as on the Live tab. */
export function Pills<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const { color } = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      contentContainerStyle={{ gap: space.sm }}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on, disabled }}
            accessibilityLabel={o.label}
            disabled={disabled}
            onPress={() => onChange(o.value)}
            hitSlop={4}
            style={({ pressed }) => ({
              minHeight: 36,
              paddingHorizontal: space.md,
              borderRadius: radius.pill,
              justifyContent: "center",
              borderWidth: 1,
              borderColor: on ? color.primary : color.border,
              backgroundColor: on ? color.primary : color.surface,
              opacity: disabled ? 0.55 : pressed ? 0.8 : 1,
            })}
          >
            <Text variant="label" style={{ color: on ? color.onPrimary : color.text }}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A labelled field made of pills (e.g. "Camera"). */
export function PillField<T extends string>(props: Parameters<typeof Pills<T>>[0]) {
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="label">{props.label}</Text>
      <Pills {...props} />
    </View>
  );
}

const pipeline: Record<PipelineStatus, [Tone, LucideIcon, string]> = {
  running: ["success", CircleCheck, "Running"],
  stopped: ["neutral", CircleDot, "Stopped"],
  error: ["danger", CircleX, "Error"],
  not_set_up: ["neutral", CircleDot, "Not set up"],
};

export function PipelineBadge({ status }: { status: PipelineStatus }) {
  const [tone, Icon, label] = pipeline[status];
  return <ToneBadge tone={tone} Icon={Icon} label={label} />;
}

export const ZONE_KIND_LABEL: Record<ZoneKind, string> = {
  restricted: "Restricted zone",
  line: "Boundary line",
  loitering: "Loitering zone",
  exclusion: "Exclusion area",
};

export const ZONE_KIND_HELP: Record<ZoneKind, string> = {
  restricted: "Raises a potential unauthorized entry when a tracked person enters it.",
  line: "Raises an event when a tracked person crosses it in the chosen direction.",
  loitering: "Raises potential loitering when a person stays more than 60 seconds (5-second occlusion tolerance).",
  exclusion: "The AI ignores movement here, for example a busy road or a swaying tree.",
};
