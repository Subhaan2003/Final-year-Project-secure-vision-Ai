import { useQuery } from "@tanstack/react-query";
import { useIsFocused, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { CAMERA_STATUS_POLL_MS } from "@/features/cameras/camera-parts";
import { camerasQueryKey } from "@/features/cameras/cameras-list";
import { updatePreferences } from "@/lib/api/auth";
import { listCameras } from "@/lib/api/cameras";
import type { Camera, UserPreferences } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { errorMessage } from "@/lib/format";
import { useTheme } from "@/theme/theme";
import { radius, size, space } from "@/theme/tokens";
import { LivePlayer } from "./live-player";

export type GridLayout = UserPreferences["live_layout"];
export const FEEDS_PER_PAGE: Record<GridLayout, number> = { "1x1": 1, "2x2": 4 };
type Tab = "all" | "online" | "offline";
const ALL = "__all__";
const NO_LOCATION = "No location";

/** A row of pill choices (DESIGN.md: pills for tabs and chips). */
function Pills<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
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
            accessibilityState={{ checked: on }}
            accessibilityLabel={o.label}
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
              opacity: pressed ? 0.8 : 1,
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

const isLive = (c: Camera) => c.status === "online" && !c.privacy_mode;

/**
 * LM-02: live grid, 1x1 or 2x2 (up to 4 feeds at once), with the same filters as the
 * web (status, location, property). The chosen layout is saved on the account (LM-06).
 * Feeds stop while another tab is open, so nothing streams in the background.
 */
export function LiveGrid() {
  const { color } = useTheme();
  const router = useRouter();
  const focused = useIsFocused();
  const { me, applyMe } = useAuth();
  const [chosen, setChosen] = useState<GridLayout | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [location, setLocation] = useState(ALL);
  const [property, setProperty] = useState(ALL);
  const [page, setPage] = useState(0);
  const cameras = useQuery({ queryKey: camerasQueryKey, queryFn: () => listCameras(), refetchInterval: CAMERA_STATUS_POLL_MS });
  const layout: GridLayout = chosen ?? me?.preferences.live_layout ?? "2x2";

  async function changeLayout(next: GridLayout) {
    setChosen(next); // show it at once
    setPage(0);
    try {
      applyMe(await updatePreferences({ live_layout: next }));
    } catch {
      // Not saved; the layout still applies for this visit.
    }
  }

  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(0);
  };

  const data = cameras.data ?? [];
  const properties = [...new Set(data.map((c) => c.property_name))].sort();
  const activeProperty = property === ALL || properties.includes(property) ? property : ALL;
  const inProperty = data.filter((c) => activeProperty === ALL || c.property_name === activeProperty);
  const locations = [...new Set(inProperty.map((c) => c.location_label ?? NO_LOCATION))].sort((a, b) =>
    a === NO_LOCATION ? 1 : b === NO_LOCATION ? -1 : a.localeCompare(b),
  );
  const activeLocation = location === ALL || locations.includes(location) ? location : ALL;
  const all = inProperty.filter((c) => activeLocation === ALL || (c.location_label ?? NO_LOCATION) === activeLocation);
  const counts = { all: all.length, online: all.filter(isLive).length, offline: all.filter((c) => !isLive(c)).length };
  const filtered = tab === "all" ? all : tab === "online" ? all.filter(isLive) : all.filter((c) => !isLive(c));
  const perPage = FEEDS_PER_PAGE[layout];
  const pages = Math.max(1, Math.ceil(filtered.length / perPage));
  const current = Math.min(page, pages - 1);
  const shown = filtered.slice(current * perPage, current * perPage + perPage);
  const open = (c: Camera) => router.push({ pathname: "/watch/[id]", params: { id: c.id } });

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: color.bg }}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }}>
        <View>
          <Text variant="screenTitle">Live</Text>
          <Text variant="small" tone="muted">
            A live view of your cameras. Audio is off.
          </Text>
        </View>

        {cameras.isPending && <ActivityIndicator accessibilityLabel="Loading cameras" color={color.text} />}
        {cameras.isError && <Alert tone="error">{errorMessage(cameras.error)}</Alert>}

        {cameras.data && data.length === 0 && (
          <View style={{ alignItems: "center", paddingVertical: space.xl, gap: space.sm }}>
            <Text variant="sectionTitle">No cameras yet</Text>
            <Text tone="muted" style={{ textAlign: "center" }}>
              Live feeds appear here once you add a camera.
            </Text>
          </View>
        )}

        {data.length > 0 && (
          <>
            <Pills
              label="Layout"
              value={layout}
              onChange={(l) => void changeLayout(l)}
              options={[
                { value: "1x1", label: "1 × 1" },
                { value: "2x2", label: "2 × 2" },
              ]}
            />
            <Pills
              label="Show cameras"
              value={tab}
              onChange={reset(setTab)}
              options={[
                { value: "all", label: `All cameras (${counts.all})` },
                { value: "online", label: `Online (${counts.online})` },
                { value: "offline", label: `Not live (${counts.offline})` },
              ]}
            />
            {properties.length > 1 && (
              <Pills
                label="Property"
                value={activeProperty}
                onChange={reset(setProperty)}
                options={[{ value: ALL, label: "All properties" }, ...properties.map((p) => ({ value: p, label: p }))]}
              />
            )}
            {locations.length > 1 && (
              <Pills
                label="Location"
                value={activeLocation}
                onChange={reset(setLocation)}
                options={[{ value: ALL, label: "All locations" }, ...locations.map((l) => ({ value: l, label: l }))]}
              />
            )}

            {shown.length === 0 ? (
              <Text tone="muted" style={{ textAlign: "center", marginTop: space.lg }}>
                No cameras in this view.
              </Text>
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.md }}>
                {shown.map((c) => (
                  // Each tile is an independent player: one failing feed does not affect the others.
                  <View key={c.id} style={{ width: layout === "2x2" ? "48%" : "100%", flexGrow: layout === "2x2" ? 1 : 0 }}>
                    <LivePlayer camera={c} compact={layout === "2x2"} active={focused} onFullScreen={() => open(c)} />
                  </View>
                ))}
              </View>
            )}

            {filtered.length > 0 && (
              <View style={{ gap: space.sm }}>
                <Text variant="small" tone="muted" style={{ fontVariant: ["tabular-nums"] }}>
                  Showing {current * perPage + 1}–{current * perPage + shown.length} of {filtered.length}{" "}
                  {filtered.length === 1 ? "camera" : "cameras"}
                </Text>
                {pages > 1 && (
                  <View style={{ flexDirection: "row", gap: space.sm }}>
                    <View style={{ flex: 1, minHeight: size.touchTarget }}>
                      <Button
                        title="Previous"
                        variant="secondary"
                        disabled={current === 0}
                        onPress={() => setPage(current - 1)}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button
                        title="Next"
                        variant="secondary"
                        disabled={current >= pages - 1}
                        onPress={() => setPage(current + 1)}
                      />
                    </View>
                  </View>
                )}
              </View>
            )}
            <Text variant="small" tone="muted">
              Video is streamed securely from your home. Your phone never receives the camera&apos;s address or
              password.
            </Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
