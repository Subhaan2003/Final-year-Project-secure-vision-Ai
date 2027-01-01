import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Alert as NativeAlert, View, type GestureResponderEvent } from "react-native";
import Svg, { Circle, Polyline } from "react-native-svg";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Screen } from "@/components/ui/screen";
import { SwitchRow } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { LivePlayer } from "@/features/live/live-player";
import { zonesApi } from "@/lib/api/preview";
import type { LineDirection, Point, Zone, ZoneKind } from "@/lib/api/preview-types";
import type { Camera } from "@/lib/api/types";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import { useTheme } from "@/theme/theme";
import { radius, space } from "@/theme/tokens";
import { camerasQuery, PillField, Pills, PreviewIntro, ZONE_KIND_HELP, ZONE_KIND_LABEL } from "./common";
import { CameraScene, H, W, ZONE_STYLE, ZoneShape, ZoneShapes, zoneAt } from "./scene";

const KINDS = Object.keys(ZONE_KIND_LABEL) as ZoneKind[];
const DIRECTION_LABEL: Record<LineDirection, string> = { in: "In only", out: "Out only", both: "Both directions" };

interface Draft {
  id: string | null;
  name: string;
  kind: ZoneKind;
  direction: LineDirection;
  points: Point[];
}

const isLine = (k: ZoneKind) => k === "line";
const complete = (d: Draft) => (isLine(d.kind) ? d.points.length === 2 : d.points.length >= 3);
const clamp = (v: number) => Math.min(1, Math.max(0, Math.round(v * 1000) / 1000));

export function ruleSummary(z: Pick<Zone, "kind" | "direction">): string {
  switch (z.kind) {
    case "restricted":
      return "Zone entry";
    case "line":
      return `Line crossing · ${DIRECTION_LABEL[z.direction ?? "both"].toLowerCase()}`;
    case "loitering":
      return "Loitering ≥ 60 s";
    case "exclusion":
      return "Ignored by the AI";
  }
}

/** Finger distance (in image pixels) that counts as touching a corner. */
const CORNER_REACH = 60;

/**
 * UE-01, UE-02, UE-06, UE-08, SA-01, PD-05 (PID05): draw zones and lines on a camera
 * snapshot. The phone's touch version of the web editor: tap to add points, drag the
 * corners, and buttons instead of the web's keyboard keys.
 */
function ZoneEditor({ camera, zones }: { camera: Camera; zones: Zone[] }) {
  const queryClient = useQueryClient();
  const { color } = useTheme();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [moved, setMoved] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["zones"] });
  const save = useMutation({
    mutationFn: (d: Draft) => {
      const body = { name: d.name, kind: d.kind, points: d.points, direction: isLine(d.kind) ? d.direction : null };
      return d.id ? zonesApi.update(d.id, body) : zonesApi.create({ ...body, camera_id: camera.id });
    },
    onSuccess: (zone) => {
      void invalidate();
      setDraft(null);
      setNotice(`Saved “${zone.name}”.`);
    },
  });
  const remove = useMutation({
    mutationFn: (zone: Zone) => zonesApi.remove(zone.id),
    onSuccess: (_, zone) => {
      void invalidate();
      if (draft?.id === zone.id) setDraft(null);
      setNotice(`Deleted “${zone.name}”.`);
    },
  });
  const errors = apiFieldErrors(save.error);

  function start(zone?: Zone) {
    save.reset();
    setNotice(null);
    if (zone) {
      setDraft({ id: zone.id, name: zone.name, kind: zone.kind, direction: zone.direction ?? "both", points: zone.points });
      setDrawing(false);
    } else {
      setDraft({ id: null, name: "", kind: "restricted", direction: "both", points: [] });
      setDrawing(true);
    }
  }

  function confirmDelete(zone: Zone) {
    NativeAlert.alert(
      `Delete “${zone.name}”?`,
      `The AI stops using this ${isLine(zone.kind) ? "line" : "zone"}. Past events keep their zone name.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete zone", style: "destructive", onPress: () => remove.mutate(zone) },
      ],
    );
  }

  /** A touch on the snapshot as a point (fractions of the image). */
  function toPoint(e: GestureResponderEvent, from = origin): Point | null {
    if (!from || size.width === 0) return null;
    const { pageX, pageY } = e.nativeEvent;
    return [clamp((pageX - from.x) / size.width), clamp((pageY - from.y) / size.height)];
  }

  function nearestCorner(p: Point): number | null {
    if (!draft) return null;
    let best: number | null = null;
    let bestDistance = CORNER_REACH;
    draft.points.forEach(([x, y], i) => {
      const d = Math.hypot((p[0] - x) * W, (p[1] - y) * H);
      if (d < bestDistance) {
        best = i;
        bestDistance = d;
      }
    });
    return best;
  }

  function onGrant(e: GestureResponderEvent) {
    // The snapshot's top-left corner on the screen, so moves can be measured from it.
    const from = { x: e.nativeEvent.pageX - e.nativeEvent.locationX, y: e.nativeEvent.pageY - e.nativeEvent.locationY };
    setOrigin(from);
    setMoved(false);
    const p = toPoint(e, from);
    setDragging(!drawing && draft && p ? nearestCorner(p) : null);
  }

  function onMove(e: GestureResponderEvent) {
    if (dragging === null || !draft) return;
    const p = toPoint(e);
    if (!p) return;
    setMoved(true);
    setDraft({ ...draft, points: draft.points.map((q, i) => (i === dragging ? p : q)) });
  }

  function onRelease(e: GestureResponderEvent) {
    const wasDragging = dragging !== null;
    setDragging(null);
    if (wasDragging && moved) return;
    const p = toPoint(e);
    if (!p) return;
    if (!drawing) {
      // Tap a saved zone to edit it.
      if (wasDragging) return;
      const others = zones.filter((z) => z.id !== draft?.id);
      const zone = zoneAt(p, others);
      if (zone) start(zone);
      return;
    }
    if (!draft) return;
    // Tapping the first point closes an area.
    const first = draft.points[0];
    if (!isLine(draft.kind) && first && draft.points.length >= 3 && Math.hypot((p[0] - first[0]) * W, (p[1] - first[1]) * H) < CORNER_REACH) {
      setDrawing(false);
      return;
    }
    const points = [...draft.points, p];
    setDraft({ ...draft, points });
    if (isLine(draft.kind) && points.length === 2) setDrawing(false);
  }

  function finish() {
    if (draft && complete(draft)) setDrawing(false);
  }

  function changeKind(kind: ZoneKind) {
    if (!draft) return;
    // Switching between a line and an area needs a new shape.
    const reshape = isLine(kind) !== isLine(draft.kind);
    setDraft({ ...draft, kind, points: reshape ? [] : draft.points });
    if (reshape) setDrawing(true);
  }

  const others = zones.filter((z) => z.id !== draft?.id);
  const hint = !draft
    ? "Choose a zone to edit it, or add a new one."
    : drawing
      ? isLine(draft.kind)
        ? "Tap two points to draw the line."
        : "Tap to add points · tap the first point or “Finish shape” to finish · “Undo point” removes the last point."
      : "Drag the corners to adjust.";

  return (
    <>
      <Card>
        <Button title="New zone" variant={drawing ? "secondary" : "primary"} onPress={() => start()} />
        {draft && drawing && (
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Button title="Finish shape" variant="secondary" disabled={!complete(draft)} onPress={finish} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title="Undo point"
                variant="secondary"
                disabled={draft.points.length === 0}
                onPress={() => setDraft({ ...draft, points: draft.points.slice(0, -1) })}
              />
            </View>
          </View>
        )}
        {draft && !drawing && (
          <Button
            title="Redraw shape"
            variant="secondary"
            onPress={() => {
              setDraft({ ...draft, points: [] });
              setDrawing(true);
            }}
          />
        )}
        <Text variant="small" tone="muted">
          {drawing ? "Drawing" : "Select"}
        </Text>
        <View
          testID="zone-canvas"
          accessibilityLabel={`Snapshot of ${camera.name}. ${hint}`}
          onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => dragging !== null}
          onResponderTerminationRequest={() => dragging === null}
          onResponderGrant={onGrant}
          onResponderMove={onMove}
          onResponderRelease={onRelease}
          style={{
            width: "100%",
            aspectRatio: 16 / 9,
            borderRadius: radius.control,
            overflow: "hidden",
            backgroundColor: color.surfaceSunken,
          }}
        >
          <View pointerEvents="none" style={{ flex: 1 }}>
            <CameraScene cameraId={camera.id} stamp={camera.name} title={`Snapshot of ${camera.name} (generated placeholder)`} />
            <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
              <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`}>
                {others.map((z) => (
                  <ZoneShape key={z.id} zone={z} />
                ))}
                {draft && draft.points.length > 0 && (
                  <>
                    {drawing && !isLine(draft.kind) ? (
                      <Polyline
                        points={draft.points.map(([x, y]) => `${x * W},${y * H}`).join(" ")}
                        fill="none"
                        stroke={ZONE_STYLE[draft.kind].color}
                        strokeWidth="6"
                      />
                    ) : (
                      <ZoneShape zone={{ ...draft, name: draft.name || "New zone" }} selected showLabel={!drawing} />
                    )}
                    {draft.points.map(([x, y], i) => (
                      <Circle
                        key={i}
                        cx={x * W}
                        cy={y * H}
                        r={i === 0 && drawing ? 26 : 22}
                        fill="#ffffff"
                        stroke={ZONE_STYLE[draft.kind].color}
                        strokeWidth="6"
                      />
                    ))}
                  </>
                )}
              </Svg>
            </View>
          </View>
        </View>
        <Text variant="small" tone="muted">
          {hint}
        </Text>
      </Card>

      <Card>
        <Text variant="sectionTitle">Zone rules</Text>
        {!draft ? (
          <Text variant="small" tone="muted">
            Select a zone on the image or in the list below, or add a new one.
          </Text>
        ) : (
          <View style={{ gap: space.md }}>
            {save.isError && !Object.keys(errors).length && <Alert tone="error">{errorMessage(save.error)}</Alert>}
            <TextField
              label="Name"
              value={draft.name}
              maxLength={60}
              error={errors.name}
              placeholder="e.g. Gate approach"
              onChangeText={(name) => setDraft({ ...draft, name })}
            />
            <PillField
              label="Type"
              value={draft.kind}
              onChange={changeKind}
              options={KINDS.map((k) => ({ value: k, label: ZONE_KIND_LABEL[k] }))}
            />
            {errors.kind ? (
              <Text variant="small" tone="danger">
                {errors.kind}
              </Text>
            ) : null}
            <Text variant="small" tone="muted">
              {ZONE_KIND_HELP[draft.kind]}
            </Text>
            {isLine(draft.kind) && (
              <View style={{ gap: space.xs }}>
                <PillField
                  label="Crossing direction"
                  value={draft.direction}
                  onChange={(direction) => setDraft({ ...draft, direction })}
                  options={(["in", "out", "both"] as const).map((d) => ({ value: d, label: DIRECTION_LABEL[d] }))}
                />
                <Text variant="small" tone="muted">
                  The arrow on the line points to the “in” side.
                </Text>
              </View>
            )}
            {errors.points ? <Alert tone="error">{errors.points}</Alert> : null}
            <Button
              title={draft.id ? "Save zone" : "Add zone"}
              loading={save.isPending}
              disabled={drawing || !complete(draft)}
              onPress={() => save.mutate(draft)}
            />
            <Button
              title="Cancel"
              variant="secondary"
              onPress={() => {
                setDraft(null);
                setDrawing(false);
              }}
            />
            {drawing && (
              <Text variant="small" tone="muted">
                Finish the shape to save.
              </Text>
            )}
          </View>
        )}
      </Card>

      {notice && <Alert tone="success">{notice}</Alert>}

      <Card>
        <Text variant="sectionTitle">Saved zones and lines · {camera.name}</Text>
        {zones.length === 0 ? (
          <View style={{ gap: space.sm, alignItems: "center" }}>
            <Text variant="label">No zones yet</Text>
            <Text variant="small" tone="muted" style={{ textAlign: "center" }}>
              Without zones the camera still detects people and fire or smoke in the whole image.
            </Text>
            <Button title="Draw your first zone" onPress={() => start()} />
          </View>
        ) : (
          zones.map((z, i) => (
            <View
              key={z.id}
              testID={`zone-${z.id}`}
              style={{
                gap: space.xs,
                paddingVertical: space.sm,
                paddingHorizontal: space.sm,
                borderRadius: radius.control,
                borderTopWidth: i === 0 ? 0 : 1,
                borderColor: color.border,
                backgroundColor: draft?.id === z.id ? color.surfaceRaised : undefined,
              }}
            >
              <View style={{ flexDirection: "row", gap: space.sm, alignItems: "baseline" }}>
                <Text variant="mono" tone="muted" style={{ fontSize: 12 }}>
                  {String(i + 1).padStart(2, "0")}
                </Text>
                <Text variant="label" style={{ flex: 1, fontSize: 15 }}>
                  {z.name}
                </Text>
              </View>
              <Text variant="small" tone="muted">
                {ZONE_KIND_LABEL[z.kind]} · {ruleSummary(z)}
              </Text>
              <View style={{ flexDirection: "row", gap: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Button title="Edit" variant="secondary" accessibilityLabel={`Edit ${z.name}`} onPress={() => start(z)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    title="Delete"
                    variant="danger"
                    accessibilityLabel={`Delete ${z.name}`}
                    loading={remove.isPending && remove.variables?.id === z.id}
                    onPress={() => confirmDelete(z)}
                  />
                </View>
              </View>
            </View>
          ))
        )}
        {remove.isError && <Alert tone="error">{errorMessage(remove.error)}</Alert>}
        <Text variant="small" tone="muted">
          Events from these zones stay “potential” until you review them.
        </Text>
      </Card>
    </>
  );
}

/** UE-09: the live view with the camera's zones drawn on top (toggle). */
function LiveWithZones({ camera, zones }: { camera: Camera; zones: Zone[] }) {
  const [show, setShow] = useState(true);
  return (
    <Card>
      <SwitchRow
        label="Show zones on the live view"
        description="Only on this screen. Recording is not affected."
        value={show}
        onValueChange={setShow}
      />
      <View>
        <LivePlayer key={camera.id} camera={camera} />
        {show && (
          <View pointerEvents="none" style={{ position: "absolute", top: 1, left: 1, right: 1, aspectRatio: 16 / 9 }}>
            <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <ZoneShapes zones={zones} />
            </Svg>
          </View>
        )}
      </View>
      <View accessibilityLabel="Zone colours" style={{ flexDirection: "row", flexWrap: "wrap", gap: space.md }}>
        {KINDS.map((k) => (
          <View key={k} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <View style={{ height: 4, width: 16, borderRadius: 2, backgroundColor: ZONE_STYLE[k].color }} />
            <Text variant="small" tone="muted">
              {ZONE_KIND_LABEL[k]}
            </Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

type Mode = "edit" | "live";

export function ZonesScreen() {
  const { color } = useTheme();
  const cameras = useQuery(camerasQuery);
  const [cameraId, setCameraId] = useState("");
  const [view, setView] = useState<Mode>("edit");
  const camera = cameras.data?.find((c) => c.id === cameraId) ?? cameras.data?.[0];
  const zones = useQuery({
    queryKey: ["zones", camera?.id ?? "all"],
    queryFn: () => zonesApi.list(camera?.id),
    enabled: Boolean(camera),
  });

  return (
    <Screen edges={["left", "right"]}>
      <PreviewIntro description="Mark the areas and lines that matter at each camera." />
      {cameras.isError && <Alert tone="error">{errorMessage(cameras.error)}</Alert>}
      {cameras.isPending && <ActivityIndicator accessibilityLabel="Loading" color={color.textMuted} />}
      {cameras.data?.length === 0 && (
        <Card>
          <Text variant="label" style={{ textAlign: "center" }}>
            No cameras yet
          </Text>
          <Text variant="small" tone="muted" style={{ textAlign: "center" }}>
            Add a camera first, then draw its zones.
          </Text>
        </Card>
      )}
      {camera && (
        <>
          <PillField
            label="Camera"
            value={camera.id}
            onChange={setCameraId}
            options={(cameras.data ?? []).map((c) => ({
              value: c.id,
              label: `${c.name}${c.location_label ? ` · ${c.location_label}` : ""}`,
            }))}
          />
          <Pills<Mode>
            label="View"
            value={view}
            onChange={setView}
            options={[
              { value: "edit", label: "Edit on snapshot" },
              { value: "live", label: "Live view with zones" },
            ]}
          />
          {zones.isPending && <ActivityIndicator accessibilityLabel="Loading zones" color={color.textMuted} />}
          {zones.isError && <Alert tone="error">{errorMessage(zones.error)}</Alert>}
          {zones.data &&
            (view === "edit" ? (
              <ZoneEditor key={camera.id} camera={camera} zones={zones.data} />
            ) : (
              <LiveWithZones camera={camera} zones={zones.data} />
            ))}
        </>
      )}
    </Screen>
  );
}
