import { useQuery } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { listCameras } from "@/lib/api/cameras";
import { ApiError } from "@/lib/api/errors";
import type { Camera } from "@/lib/api/types";
import { webUrl } from "@/lib/config";
import { useTheme } from "@/theme/theme";
import { radius, space } from "@/theme/tokens";
import { CameraCard } from "./camera-card";
import { CAMERA_STATUS_POLL_MS, cameraState, type CameraFilter } from "./camera-parts";

export const camerasQueryKey = ["cameras"] as const;

const filters: { value: CameraFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "online", label: "Online" },
  { value: "offline", label: "Offline" },
  { value: "error", label: "Error" },
  { value: "privacy", label: "Privacy mode" },
];

function FilterChips({
  cameras,
  value,
  onChange,
}: {
  cameras: Camera[];
  value: CameraFilter;
  onChange: (value: CameraFilter) => void;
}) {
  const { color } = useTheme();
  const count = (f: CameraFilter) => (f === "all" ? cameras.length : cameras.filter((c) => cameraState(c) === f).length);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel="Filter by status"
      contentContainerStyle={{ gap: space.sm }}
    >
      {filters.map((f) => {
        const active = f.value === value;
        return (
          <Pressable
            key={f.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            accessibilityLabel={`${f.label}, ${count(f.value)}`}
            onPress={() => onChange(f.value)}
            hitSlop={4}
            style={({ pressed }) => ({
              minHeight: 36,
              paddingHorizontal: space.md,
              borderRadius: radius.pill,
              justifyContent: "center",
              borderWidth: 1,
              borderColor: active ? color.primary : color.border,
              backgroundColor: active ? color.primary : color.surface,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Text variant="label" style={{ color: active ? color.onPrimary : color.text }}>
              {f.label} <Text variant="mono" style={{ color: active ? color.onPrimary : color.textMuted }}>{count(f.value)}</Text>
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Cameras that need attention: not streaming and not in privacy mode (as on web). */
function AttentionNotice({ cameras }: { cameras: Camera[] }) {
  const down = cameras.filter((c) => c.status !== "online" && !c.privacy_mode);
  if (down.length === 0) return null;
  return (
    <Alert tone="warning">
      {down.map((c) => c.name).join(", ")} {down.length === 1 ? "is" : "are"} not streaming. The reason is shown
      on the camera below.
    </Alert>
  );
}

function EmptyState() {
  const web = webUrl();
  return (
    <View style={{ alignItems: "center", paddingVertical: space.xl, gap: space.sm }}>
      <Text variant="sectionTitle">No cameras yet</Text>
      <Text tone="muted" style={{ textAlign: "center" }}>
        Cameras are added in the web app. They show up here once they are connected.
      </Text>
      {web && (
        <View style={{ alignSelf: "stretch", marginTop: space.md }}>
          <Button title="Open the web app" onPress={() => void Linking.openURL(`${web}/homeowner/cameras`)} />
        </View>
      )}
    </View>
  );
}

/** CM-04 / CM-07 / CM-09 / CM-10: the Homeowner's cameras with live status. Read-only on mobile. */
export function CamerasList() {
  const { color } = useTheme();
  const router = useRouter();
  const [filter, setFilter] = useState<CameraFilter>("all");
  const [refreshing, setRefreshing] = useState(false);
  const cameras = useQuery({
    queryKey: camerasQueryKey,
    queryFn: () => listCameras(),
    // Status changes (camera unreachable / back again) show up without pulling down.
    refetchInterval: CAMERA_STATUS_POLL_MS,
  });

  const all = cameras.data ?? [];
  const shown = filter === "all" ? all : all.filter((c) => cameraState(c) === filter);
  const online = all.filter((c) => cameraState(c) === "online").length;

  async function refresh() {
    setRefreshing(true);
    try {
      await cameras.refetch();
    } finally {
      setRefreshing(false);
    }
  }

  const header = (
    <View style={{ gap: space.md, marginBottom: space.md }}>
      <View>
        <Text variant="screenTitle">Cameras</Text>
        {cameras.data && all.length > 0 && (
          <Text variant="small" tone="muted">
            {all.length} {all.length === 1 ? "camera" : "cameras"} · {online} online
          </Text>
        )}
      </View>
      {cameras.isError && (
        <View style={{ gap: space.sm }}>
          <Alert tone="error">
            {cameras.error instanceof ApiError ? cameras.error.message : "Could not load your cameras."}
          </Alert>
          <Button title="Try again" variant="secondary" onPress={() => void refresh()} loading={refreshing} />
        </View>
      )}
      {all.length > 0 && (
        <>
          <FilterChips cameras={all} value={filter} onChange={setFilter} />
          <AttentionNotice cameras={all} />
        </>
      )}
    </View>
  );

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: color.bg }}>
      <FlatList
        testID="cameras-list"
        data={shown}
        keyExtractor={(c) => c.id}
        renderItem={({ item }) => (
          <CameraCard
            camera={item}
            now={cameras.dataUpdatedAt}
            onPress={() => router.push({ pathname: "/cameras/[id]", params: { id: item.id } })}
          />
        )}
        ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        ListHeaderComponent={header}
        ListEmptyComponent={
          cameras.isPending ? (
            <ActivityIndicator accessibilityLabel="Loading cameras" color={color.text} style={{ marginTop: space.xl }} />
          ) : cameras.data && all.length === 0 ? (
            <EmptyState />
          ) : cameras.data ? (
            <Text tone="muted" style={{ textAlign: "center", marginTop: space.lg }}>
              No cameras match this filter.
            </Text>
          ) : undefined
        }
        contentContainerStyle={{ padding: space.lg }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={color.text} colors={[color.accent]} />
        }
      />
    </SafeAreaView>
  );
}
