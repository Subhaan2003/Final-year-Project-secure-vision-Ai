"use client";

import { Download, Pause, Play } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { EVENT_LABELS, type LineDirection, type Point, type SecurityEvent, type Zone, type ZoneKind } from "@/lib/api/preview-types";
import { percent } from "./common";

/**
 * MOCK MODE: generated placeholder "camera images" (no real footage, no real
 * people). The scene is a fixed-colour drawing, like the mock test pattern,
 * so it stays the same in both themes. Overlays use 1600 x 900 coordinates.
 */
export const W = 1600;
export const H = 900;

export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

type Variant = "gate" | "lawn" | "driveway";
function variantFor(cameraId: string): Variant {
  if (cameraId.includes("gate")) return "gate";
  if (cameraId.includes("back") || cameraId.includes("lawn")) return "lawn";
  return (["gate", "lawn", "driveway"] as const)[hash(cameraId) % 3];
}

function Backdrop({ variant, gradientId }: { variant: Variant; gradientId: string }) {
  return (
    <>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#56626e" />
          <stop offset="1" stopColor="#8d99a4" />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#${gradientId})`} />
      {variant === "gate" && (
        <>
          <rect x="520" y="170" width="560" height="260" fill="#6f6a63" />
          <polygon points="480,180 800,60 1120,180" fill="#3d4248" />
          <rect x="740" y="290" width="120" height="140" fill="#3a3632" />
          <rect x="580" y="240" width="110" height="80" fill="#4b5560" />
          <rect x="910" y="240" width="110" height="80" fill="#4b5560" />
          <rect x="0" y="430" width={W} height={H - 430} fill="#4d5a45" />
          <rect x="0" y="400" width="600" height="70" fill="#8a8178" />
          <rect x="1000" y="400" width="600" height="70" fill="#8a8178" />
          <polygon points="640,470 960,470 1300,900 300,900" fill="#8f8c86" />
          <rect x="0" y="780" width="320" height="120" fill="#55575a" />
        </>
      )}
      {variant === "lawn" && (
        <>
          <rect x="0" y="300" width={W} height="40" fill="#6b5f52" />
          {Array.from({ length: 17 }, (_, i) => (
            <rect key={i} x={i * 100 + 10} y="250" width="16" height="90" fill="#6b5f52" />
          ))}
          <rect x="0" y="340" width={W} height={H - 340} fill="#4f6046" />
          <rect x="1320" y="160" width="40" height="260" fill="#4a3d31" />
          <circle cx="1340" cy="160" r="150" fill="#3e4d38" />
          <rect x="80" y="700" width="420" height="200" fill="#7d7872" />
        </>
      )}
      {variant === "driveway" && (
        <>
          <rect x="140" y="160" width="700" height="300" fill="#6a6660" />
          <rect x="260" y="280" width="380" height="180" fill="#4a4e53" />
          <polygon points="100,170 490,40 880,170" fill="#3d4248" />
          <rect x="0" y="460" width={W} height={H - 460} fill="#4f5a46" />
          <polygon points="260,460 640,460 1000,900 0,900" fill="#85837e" />
        </>
      )}
    </>
  );
}

/** Abstract figure (no face, no identity), feet at (x, y). */
function Figure({ x, y, obscured = false }: { x: number; y: number; obscured?: boolean }) {
  return (
    <g>
      <circle cx={x} cy={y - 205} r="26" fill={obscured ? "#1c1f23" : "#2a2f36"} />
      {obscured && <rect x={x - 30} y={y - 214} width="60" height="22" rx="8" fill="#14171a" />}
      <rect x={x - 38} y={y - 175} width="76" height="110" rx="26" fill="#2a2f36" />
      <rect x={x - 32} y={y - 75} width="26" height="75" rx="10" fill="#2a2f36" />
      <rect x={x + 6} y={y - 75} width="26" height="75" rx="10" fill="#2a2f36" />
    </g>
  );
}

function Fire({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <circle cx={x - 40} cy={y - 230} r="70" fill="#9aa1a8" opacity="0.55" />
      <circle cx={x + 40} cy={y - 290} r="90" fill="#aab0b6" opacity="0.45" />
      <path d={`M${x - 70} ${y} Q${x - 80} ${y - 90} ${x - 20} ${y - 160} Q${x - 10} ${y - 80} ${x + 20} ${y - 120} Q${x + 80} ${y - 60} ${x + 70} ${y} Z`} fill="#ea7a26" />
      <path d={`M${x - 35} ${y} Q${x - 40} ${y - 60} ${x} ${y - 95} Q${x + 40} ${y - 50} ${x + 35} ${y} Z`} fill="#f7c24a" />
    </g>
  );
}

/** Detection box + label, like the PID07 design ("Potential person · 94%"). */
function Detection({ x, y, w, h, label }: { x: number; y: number; w: number; h: number; label: string }) {
  const tagWidth = Math.max(200, label.length * 16.5 + 32);
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#fbbf24" strokeWidth="5" />
      <rect x={x} y={y - 56} width={tagWidth} height="50" rx="8" fill="#fbbf24" />
      <text x={x + 16} y={y - 21} fontFamily="ui-sans-serif, system-ui, sans-serif" fontSize="32" fontWeight="600" fill="#111418">
        {label}
      </text>
    </g>
  );
}

export function CameraScene({
  cameraId,
  stamp,
  children,
  svgRef,
  title,
}: {
  cameraId: string;
  /** Text in the top-right corner, like a camera's on-screen time. */
  stamp?: string;
  children?: ReactNode;
  svgRef?: Ref<SVGSVGElement>;
  title: string;
}) {
  const gradientId = useId().replace(/:/g, "");
  return (
    <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} xmlns="http://www.w3.org/2000/svg" role="img" className="block size-full">
      <title>{title}</title>
      <Backdrop variant={variantFor(cameraId)} gradientId={gradientId} />
      {children}
      {stamp && (
        <text x={W - 30} y="54" textAnchor="end" fontFamily="ui-monospace, monospace" fontSize="30" fill="#ffffff" opacity="0.9">
          {stamp}
        </text>
      )}
    </svg>
  );
}

/** Where the event's subject is drawn; `t` (0–1) moves it during a clip. */
function subjectAt(event: SecurityEvent, t: number) {
  const seed = hash(event.id);
  const startX = 380 + (seed % 700);
  const x = startX + t * (seed % 2 ? 220 : -220);
  const y = 640 + ((seed >> 4) % 160);
  return { x, y };
}

function EventSubject({ event, t }: { event: SecurityEvent; t: number }) {
  const { x, y } = subjectAt(event, t);
  const label = `${EVENT_LABELS[event.type].replace(" (for review)", "")} · ${percent(event.confidence)}`;
  if (event.type === "fire_smoke") {
    return (
      <>
        <Fire x={x} y={y} />
        <Detection x={x - 160} y={y - 390} w={320} h={400} label={label} />
      </>
    );
  }
  return (
    <>
      <Figure x={x} y={y} obscured={event.type === "face_obscured"} />
      <Detection x={x - 70} y={y - 250} w={140} h={262} label={label} />
    </>
  );
}

const stampFor = (iso: string, plusSeconds = 0) => {
  const d = new Date(Date.parse(iso) + plusSeconds * 1000);
  return `${d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" })} ${d.toLocaleTimeString(undefined, { hour12: false })}`;
};

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** EE-04 / EE-06: snapshot or short clip of an event, with evidence download. */
export function EventMedia({ event, zone }: { event: SecurityEvent; zone?: Zone | null }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const clipSeconds = event.media.kind === "clip" ? event.media.seconds : 0;
  const [position, setPosition] = useState(0); // seconds into the clip
  const [playing, setPlaying] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const dt = (now - last) / 1000;
      last = now;
      setPosition((p) => {
        const next = p + dt;
        if (next >= clipSeconds) {
          setPlaying(false);
          return clipSeconds;
        }
        return next;
      });
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, clipSeconds]);

  const t = clipSeconds ? position / clipSeconds : 0;

  async function download() {
    if (!svgRef.current) return;
    setDownloading(true);
    try {
      await downloadSvgAsPng(svgRef.current, `${event.id}-evidence.png`);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div>
      <div className="relative aspect-video overflow-hidden rounded-[var(--radius-button)] bg-surface-sunken">
        <CameraScene
          cameraId={event.camera_id ?? event.camera_name}
          svgRef={svgRef}
          stamp={`${event.camera_name} · ${stampFor(event.occurred_at, position)}`}
          title={`Placeholder ${event.media.kind === "clip" ? "clip frame" : "snapshot"}: ${EVENT_LABELS[event.type]} at ${event.camera_name}`}
        >
          {zone && <ZoneShape zone={zone} showLabel={false} />}
          <EventSubject event={event} t={t} />
        </CameraScene>
      </div>
      {event.media.kind === "clip" && (
        <div className="mt-2 flex items-center gap-3 rounded-[var(--radius-button)] bg-surface-raised px-3 py-2">
          <button
            type="button"
            onClick={() => {
              if (position >= clipSeconds) setPosition(0);
              setPlaying((p) => !p);
            }}
            className="rounded-[var(--radius-button)] p-1.5 text-text hover:bg-surface-sunken"
            aria-label={playing ? "Pause clip" : "Play clip"}
            title={playing ? "Pause" : "Play"}
          >
            {playing ? <Pause className="size-[18px]" aria-hidden="true" /> : <Play className="size-[18px]" aria-hidden="true" />}
          </button>
          <span className="font-mono text-xs text-text-muted tabular-nums">
            {mmss(position)} / {mmss(clipSeconds)}
          </span>
          <input
            type="range"
            min={0}
            max={clipSeconds}
            step={0.1}
            value={position}
            onChange={(e) => {
              setPlaying(false);
              setPosition(Number(e.target.value));
            }}
            aria-label="Clip position"
            className="min-w-0 flex-1 accent-[var(--color-primary)]"
          />
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-text-muted">
          {event.media.kind === "clip" ? `Short clip (${clipSeconds} s)` : "Snapshot"} · generated placeholder image, no real
          footage
        </p>
        <Button variant="secondary" onClick={download} loading={downloading}>
          <Download className="size-4" aria-hidden="true" />
          Download evidence
        </Button>
      </div>
    </div>
  );
}

/** Saves the drawn scene as a PNG file (EE-06 evidence download). */
export async function downloadSvgAsPng(svg: SVGSVGElement, filename: string): Promise<void> {
  // A saved image has no stylesheet, so theme colours (var(--…)) are written in as values.
  const styles = getComputedStyle(svg);
  const markup = new XMLSerializer()
    .serializeToString(svg)
    .replace(/var\((--[a-z0-9-]+)\)/g, (_, name: string) => styles.getPropertyValue(name).trim() || "#ffffff");
  const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Could not draw the image."));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    canvas.getContext("2d")?.drawImage(image, 0, 0, W, H);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Could not create the file.");
    saveBlob(blob, filename);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function saveBlob(blob: Blob, filename: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// ---------- Zone drawing (shared by the zone editor, live view and event details) ----------

export const ZONE_STYLE: Record<ZoneKind, { color: string; dash?: string; fill: number }> = {
  restricted: { color: "var(--color-on-video-danger)", fill: 0.18 },
  line: { color: "var(--color-on-video-warning)", fill: 0 },
  loitering: { color: "var(--color-on-video-accent)", fill: 0.16 },
  exclusion: { color: "var(--color-on-video-neutral)", dash: "18 12", fill: 0.28 },
};

/** The size of the drawing: the longer side has 1600 units, so lines and labels look the same on every shape. */
export interface Area {
  w: number;
  h: number;
}
export const WIDE: Area = { w: W, h: H };
export function areaFor(width: number, height: number): Area {
  const scale = W / Math.max(width, height);
  return { w: Math.round(width * scale), h: Math.round(height * scale) };
}

const toPx = ([x, y]: Point, area: Area) => [x * area.w, y * area.h] as const;

/** Arrows across a boundary line showing which crossing raises an event. */
function DirectionArrows({ a, b, direction, color, area }: { a: Point; b: Point; direction: LineDirection; color: string; area: Area }) {
  const [x1, y1] = toPx(a, area);
  const [x2, y2] = toPx(b, area);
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
      <g key={key} style={{ stroke: color, fill: color }}>
        <line x1={baseX} y1={baseY} x2={tipX} y2={tipY} strokeWidth="6" />
        <polygon
          points={`${tipX + nx * 18 * sign},${tipY + ny * 18 * sign} ${tipX + px},${tipY + py} ${tipX - px},${tipY - py}`}
          strokeWidth="0"
        />
      </g>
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
  area = WIDE,
}: {
  zone: Pick<Zone, "kind" | "points" | "direction" | "name">;
  area?: Area;
  selected?: boolean;
  showLabel?: boolean;
}) {
  const style = ZONE_STYLE[zone.kind];
  const pts = zone.points.map((p) => toPx(p, area));
  if (pts.length === 0) return null;
  const [lx, ly] = pts.reduce(([ax, ay], [x, y]) => (y < ay ? [x, y] : [ax, ay]), pts[0]);
  return (
    <g>
      {zone.kind === "line" ? (
        pts.length === 2 && (
          <>
            <line x1={pts[0][0]} y1={pts[0][1]} x2={pts[1][0]} y2={pts[1][1]} strokeWidth={selected ? 9 : 6} style={{ stroke: style.color }} />
            {zone.direction && <DirectionArrows a={zone.points[0]} b={zone.points[1]} direction={zone.direction} color={style.color} area={area} />}
          </>
        )
      ) : (
        <polygon
          points={pts.map((p) => p.join(",")).join(" ")}
          strokeWidth={selected ? 8 : 5}
          strokeDasharray={style.dash}
          style={{ stroke: style.color, fill: style.color, fillOpacity: style.fill }}
        />
      )}
      {showLabel && (
        <g>
          <rect x={lx - 4} y={ly - 60} width={Math.max(130, zone.name.length * 19 + 28)} height="48" rx="8" fill="rgba(0,0,0,0.62)" />
          <text x={lx + 10} y={ly - 27} fontFamily="ui-sans-serif, system-ui, sans-serif" fontSize="30" fontWeight="600" style={{ fill: "var(--color-on-video)" }}>
            {zone.name}
          </text>
        </g>
      )}
    </g>
  );
}

export function ZoneShapes({ zones, selectedId, area }: { zones: Zone[]; selectedId?: string | null; area?: Area }) {
  return (
    <>
      {zones.map((z) => (
        <ZoneShape key={z.id} zone={z} selected={z.id === selectedId} area={area} />
      ))}
    </>
  );
}

/** Small still of an event for lists (generated placeholder). */
export function EventThumb({ event }: { event: SecurityEvent }) {
  return (
    <span className="block aspect-video w-24 shrink-0 overflow-hidden rounded-md bg-surface-sunken" aria-hidden="true">
      <CameraScene cameraId={event.camera_id ?? event.camera_name} title="">
        <EventSubject event={event} t={0} />
      </CameraScene>
    </span>
  );
}
