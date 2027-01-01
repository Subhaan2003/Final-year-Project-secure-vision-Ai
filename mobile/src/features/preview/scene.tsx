import { useId, type ReactNode } from "react";
import Svg, { Circle, Defs, G, Line, LinearGradient, Polygon, Rect, Stop, Text as SvgText } from "react-native-svg";
import type { LineDirection, Point, Zone, ZoneKind } from "@/lib/api/preview-types";
import { sceneHint, type SceneKind } from "@/lib/preview-scene";

/**
 * PREVIEW: generated placeholder "camera images" (no real footage, no real people),
 * drawn as on the web (web/src/features/preview/scene.tsx). The scene uses fixed
 * colours, like the test pattern, so it is the same in both themes. Overlays use
 * 1600 x 900 coordinates.
 */
export const W = 1600;
export const H = 900;

export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function variantFor(cameraId: string): SceneKind {
  const hint = sceneHint(cameraId);
  if (hint) return hint;
  if (cameraId.includes("gate")) return "gate";
  if (cameraId.includes("back") || cameraId.includes("lawn")) return "lawn";
  return (["gate", "lawn", "driveway"] as const)[hash(cameraId) % 3];
}

function Backdrop({ variant, gradientId }: { variant: SceneKind; gradientId: string }) {
  return (
    <>
      <Defs>
        <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#56626e" />
          <Stop offset="1" stopColor="#8d99a4" />
        </LinearGradient>
      </Defs>
      <Rect width={W} height={H} fill={`url(#${gradientId})`} />
      {variant === "gate" && (
        <>
          <Rect x="520" y="170" width="560" height="260" fill="#6f6a63" />
          <Polygon points="480,180 800,60 1120,180" fill="#3d4248" />
          <Rect x="740" y="290" width="120" height="140" fill="#3a3632" />
          <Rect x="580" y="240" width="110" height="80" fill="#4b5560" />
          <Rect x="910" y="240" width="110" height="80" fill="#4b5560" />
          <Rect x="0" y="430" width={W} height={H - 430} fill="#4d5a45" />
          <Rect x="0" y="400" width="600" height="70" fill="#8a8178" />
          <Rect x="1000" y="400" width="600" height="70" fill="#8a8178" />
          <Polygon points="640,470 960,470 1300,900 300,900" fill="#8f8c86" />
          <Rect x="0" y="780" width="320" height="120" fill="#55575a" />
        </>
      )}
      {variant === "lawn" && (
        <>
          <Rect x="0" y="300" width={W} height="40" fill="#6b5f52" />
          {Array.from({ length: 17 }, (_, i) => (
            <Rect key={i} x={i * 100 + 10} y="250" width="16" height="90" fill="#6b5f52" />
          ))}
          <Rect x="0" y="340" width={W} height={H - 340} fill="#4f6046" />
          <Rect x="1320" y="160" width="40" height="260" fill="#4a3d31" />
          <Circle cx="1340" cy="160" r="150" fill="#3e4d38" />
          <Rect x="80" y="700" width="420" height="200" fill="#7d7872" />
        </>
      )}
      {variant === "driveway" && (
        <>
          <Rect x="140" y="160" width="700" height="300" fill="#6a6660" />
          <Rect x="260" y="280" width="380" height="180" fill="#4a4e53" />
          <Polygon points="100,170 490,40 880,170" fill="#3d4248" />
          <Rect x="0" y="460" width={W} height={H - 460} fill="#4f5a46" />
          <Polygon points="260,460 640,460 1000,900 0,900" fill="#85837e" />
        </>
      )}
    </>
  );
}

/** The camera "image", filling its parent (give the parent a 16:9 size). */
export function CameraScene({
  cameraId,
  stamp,
  children,
  title,
}: {
  cameraId: string;
  /** Text in the top-right corner, like a camera's on-screen time. */
  stamp?: string;
  children?: ReactNode;
  title: string;
}) {
  const gradientId = `sky${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox={`0 0 ${W} ${H}`}
      accessible={Boolean(title)}
      accessibilityRole={title ? "image" : undefined}
      accessibilityLabel={title || undefined}
    >
      <Backdrop variant={variantFor(cameraId)} gradientId={gradientId} />
      {children}
      {stamp ? (
        <SvgText x={W - 30} y="54" textAnchor="end" fontFamily="monospace" fontSize="30" fill="#ffffff" opacity={0.9}>
          {stamp}
        </SvgText>
      ) : null}
    </Svg>
  );
}

// ---------- Zone drawing (zone editor and live view) ----------

/** The web's on-video colours (DESIGN.md): red-400, amber-400, teal-300 and slate-400. */
export const ZONE_STYLE: Record<ZoneKind, { color: string; dash?: string; fill: number }> = {
  restricted: { color: "#f87171", fill: 0.18 },
  line: { color: "#fbbf24", fill: 0 },
  loitering: { color: "#5eead4", fill: 0.16 },
  exclusion: { color: "#94a3b8", dash: "18 12", fill: 0.28 },
};

const toPx = ([x, y]: Point) => [x * W, y * H] as const;

/** Arrows across a boundary line showing which crossing raises an event. */
function DirectionArrows({ a, b, direction, color }: { a: Point; b: Point; direction: LineDirection; color: string }) {
  const [x1, y1] = toPx(a);
  const [x2, y2] = toPx(b);
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  // "In" points to the right-hand side when walking from the first point to the second.
  const nx = -(y2 - y1) / len;
  const ny = (x2 - x1) / len;
  const arrow = (sign: 1 | -1, key: string) => {
    const tipX = mx + nx * 70 * sign;
    const tipY = my + ny * 70 * sign;
    const baseX = mx + nx * 14 * sign;
    const baseY = my + ny * 14 * sign;
    const px = -ny * 16;
    const py = nx * 16;
    return (
      <G key={key}>
        <Line x1={baseX} y1={baseY} x2={tipX} y2={tipY} stroke={color} strokeWidth="6" />
        <Polygon
          points={`${tipX + nx * 18 * sign},${tipY + ny * 18 * sign} ${tipX + px},${tipY + py} ${tipX - px},${tipY - py}`}
          fill={color}
        />
      </G>
    );
  };
  return (
    <>
      {(direction === "in" || direction === "both") && arrow(1, "in")}
      {(direction === "out" || direction === "both") && arrow(-1, "out")}
    </>
  );
}

export function ZoneShape({
  zone,
  selected = false,
  showLabel = true,
}: {
  zone: Pick<Zone, "kind" | "points" | "direction" | "name">;
  selected?: boolean;
  showLabel?: boolean;
}) {
  const style = ZONE_STYLE[zone.kind];
  const pts = zone.points.map(toPx);
  if (pts.length === 0) return null;
  const [lx, ly] = pts.reduce(([ax, ay], [x, y]) => (y < ay ? [x, y] : [ax, ay]), pts[0]);
  return (
    <G>
      {zone.kind === "line" ? (
        pts.length === 2 && (
          <>
            <Line
              x1={pts[0][0]}
              y1={pts[0][1]}
              x2={pts[1][0]}
              y2={pts[1][1]}
              stroke={style.color}
              strokeWidth={selected ? 9 : 6}
            />
            {zone.direction && <DirectionArrows a={zone.points[0]} b={zone.points[1]} direction={zone.direction} color={style.color} />}
          </>
        )
      ) : (
        <Polygon
          points={pts.map((p) => p.join(",")).join(" ")}
          stroke={style.color}
          strokeWidth={selected ? 8 : 5}
          strokeDasharray={style.dash}
          fill={style.color}
          fillOpacity={style.fill}
        />
      )}
      {showLabel && (
        <G>
          <Rect x={lx - 4} y={ly - 60} width={Math.max(130, zone.name.length * 19 + 28)} height="48" rx="8" fill="#000000" fillOpacity={0.62} />
          <SvgText x={lx + 10} y={ly - 27} fontSize="30" fontWeight="600" fill="#ffffff">
            {zone.name}
          </SvgText>
        </G>
      )}
    </G>
  );
}

export function ZoneShapes({ zones, selectedId }: { zones: Zone[]; selectedId?: string | null }) {
  return (
    <>
      {zones.map((z) => (
        <ZoneShape key={z.id} zone={z} selected={z.id === selectedId} />
      ))}
    </>
  );
}

// ---------- Hit tests for taps on the phone ----------

function insidePolygon([x, y]: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance in image pixels (1600 x 900) from a point to a line segment. */
function segmentDistance(p: Point, a: Point, b: Point): number {
  const [px, py] = toPx(p);
  const [ax, ay] = toPx(a);
  const [bx, by] = toPx(b);
  const dx = bx - ax;
  const dy = by - ay;
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** The zone under a tap (the one drawn last wins, as on the web), or null. */
export function zoneAt(point: Point, zones: Zone[]): Zone | null {
  for (let i = zones.length - 1; i >= 0; i--) {
    const z = zones[i];
    const hit =
      z.kind === "line"
        ? z.points.length === 2 && segmentDistance(point, z.points[0], z.points[1]) < 40
        : z.points.length >= 3 && insidePolygon(point, z.points);
    if (hit) return z;
  }
  return null;
}
