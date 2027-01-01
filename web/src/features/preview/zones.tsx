"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera as CameraIcon, Check, MousePointer2, PenLine, Plus, Trash2, Undo2 } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SelectField, TextField } from "@/components/ui/field";
import { PillTabs } from "@/components/ui/pill-tabs";
import { Skeleton, SkeletonRows } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { LivePlayer } from "@/features/live/live-player";
import { zonesApi } from "@/lib/api/endpoints/zones";
import type { LineDirection, Point, Zone, ZoneKind } from "@/lib/api/preview-types";
import type { Camera } from "@/lib/api/types";
import { config } from "@/lib/config";
import { apiFieldErrors, errorMessage } from "@/lib/format";
import { ZONE_KIND_HELP, ZONE_KIND_LABEL } from "./common";
import { camerasQuery, zonesQuery } from "./queries";
import { areaFor, CameraScene, WIDE, ZONE_STYLE, ZoneShape, ZoneShapes } from "./scene";
import { useCameraPicture } from "./use-camera-picture";

// Mock mode draws a scene. Live mode asks the computer at home for a real picture, and without one it shows
// a plain labelled area: never a demo picture.
const DRAWN_SCENE = config.apiMode === "mock";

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

/** The drawing area while there is no camera picture: a plain grid that says so, and why. */
function NoPicture({ loading, why }: { loading: boolean; why?: string }) {
  return (
    <div className="absolute inset-0 bg-[#56626e] bg-[linear-gradient(rgb(255_255_255/0.08)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.08)_1px,transparent_1px)] bg-[size:10%_10%] p-4 text-on-video">
      <p className="text-sm font-medium" role="status">
        {loading ? "Getting a picture from the camera…" : "No camera picture"}
      </p>
      {!loading && (
        <p className="mt-1 max-w-sm text-xs">
          {why} This empty area stands for the full camera image: draw where the zone would be in the camera&apos;s view.
        </p>
      )}
    </div>
  );
}

/** UE-01, UE-02, UE-06, UE-08, SA-01, PD-05 (PID05): draw zones and lines on the camera image. */
function ZoneEditor({ camera, zones }: { camera: Camera; zones: Zone[] }) {
  const queryClient = useQueryClient();
  const svgRef = useRef<SVGSVGElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Zone | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const picture = useCameraPicture(camera.id, !DRAWN_SCENE);
  // The drawing area has the shape of the real picture, so a zone is exactly where it was drawn.
  const shape = picture.data;
  const area = shape ? areaFor(shape.width, shape.height) : WIDE;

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
      setConfirmDelete(null);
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

  function toPoint(clientX: number, clientY: number): Point | null {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return null;
    return [clamp((clientX - rect.left) / rect.width), clamp((clientY - rect.top) / rect.height)];
  }

  function finish() {
    if (draft && complete(draft)) setDrawing(false);
  }

  function onCanvasClick(e: PointerEvent<SVGSVGElement>) {
    if (!drawing || !draft) return;
    const p = toPoint(e.clientX, e.clientY);
    if (!p) return;
    // Clicking the first point closes an area.
    const first = draft.points[0];
    if (!isLine(draft.kind) && first && draft.points.length >= 3 && Math.hypot((p[0] - first[0]) * area.w, (p[1] - first[1]) * area.h) < 30) {
      setDrawing(false);
      return;
    }
    const points = [...draft.points, p];
    setDraft({ ...draft, points });
    if (isLine(draft.kind) && points.length === 2) setDrawing(false);
  }

  function onKey(e: KeyboardEvent) {
    if (!draft || !drawing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      setDraft(null);
      setDrawing(false);
    } else if (e.key === "Enter") {
      e.preventDefault();
      finish();
    } else if (e.key === "Backspace") {
      e.preventDefault();
      setDraft({ ...draft, points: draft.points.slice(0, -1) });
    }
  }

  // Drag a corner of the shape being edited.
  function onPointerMove(e: PointerEvent<SVGSVGElement>) {
    if (dragging === null || !draft) return;
    const p = toPoint(e.clientX, e.clientY);
    if (p) setDraft({ ...draft, points: draft.points.map((q, i) => (i === dragging ? p : q)) });
  }

  function nudge(index: number, e: KeyboardEvent<SVGCircleElement>) {
    const step = e.shiftKey ? 0.05 : 0.01;
    const move: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const d = move[e.key];
    if (!d || !draft) return;
    e.preventDefault();
    setDraft({ ...draft, points: draft.points.map((q, i) => (i === index ? [clamp(q[0] + d[0]), clamp(q[1] + d[1])] : q)) });
  }

  function changeKind(kind: ZoneKind) {
    if (!draft) return;
    // Switching between a line and an area needs a new shape.
    const reshape = isLine(kind) !== isLine(draft.kind);
    setDraft({ ...draft, kind, points: reshape ? [] : draft.points });
    if (reshape) setDrawing(true);
  }

  useEffect(() => {
    if (dragging === null) return;
    const stop = () => setDragging(null);
    window.addEventListener("pointerup", stop);
    return () => window.removeEventListener("pointerup", stop);
  }, [dragging]);

  const others = zones.filter((z) => z.id !== draft?.id);
  const hint = !draft
    ? "Choose a zone to edit it, or add a new one."
    : drawing
      ? isLine(draft.kind)
        ? "Click two points to draw the line · Esc to cancel"
        : "Click to add points · click the first point or press Enter to finish · Backspace removes the last point · Esc to cancel"
      : "Drag the corners to adjust (or focus a corner and use the arrow keys).";

  return (
    <>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Card>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button variant={drawing ? "secondary" : "primary"} onClick={() => start()}>
              <Plus className="size-4" aria-hidden="true" />
              New zone
            </Button>
            {draft && drawing && (
              <>
                <Button variant="secondary" onClick={finish} disabled={!complete(draft)}>
                  <Check className="size-4" aria-hidden="true" />
                  Finish shape
                </Button>
                <Button
                  variant="secondary"
                  disabled={draft.points.length === 0}
                  onClick={() => setDraft({ ...draft, points: draft.points.slice(0, -1) })}
                >
                  <Undo2 className="size-4" aria-hidden="true" />
                  Undo point
                </Button>
              </>
            )}
            {draft && !drawing && (
              <Button variant="secondary" onClick={() => { setDraft({ ...draft, points: [] }); setDrawing(true); }}>
                <PenLine className="size-4" aria-hidden="true" />
                Redraw shape
              </Button>
            )}
            {!DRAWN_SCENE && (
              <Button variant="secondary" loading={picture.isFetching} onClick={() => void picture.refetch()}>
                <CameraIcon className="size-4" aria-hidden="true" />
                New picture
              </Button>
            )}
            <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-text-muted">
              {drawing ? <PenLine className="size-3.5" aria-hidden="true" /> : <MousePointer2 className="size-3.5" aria-hidden="true" />}
              {drawing ? "Drawing" : "Select"}
            </span>
          </div>
          <div
            tabIndex={0}
            onKeyDown={onKey}
            aria-label={`${DRAWN_SCENE || shape ? "Snapshot of" : "Drawing area for"} ${camera.name}. ${hint}`}
            className={`relative mx-auto max-w-full overflow-hidden rounded-[var(--radius-button)] bg-surface-sunken ${drawing ? "cursor-crosshair" : ""}`}
            // An upright picture is as high as most of the window, not as wide as the page.
            style={{ aspectRatio: `${area.w} / ${area.h}`, width: area.h > area.w ? `${(75 * area.w) / area.h}vh` : "100%" }}
          >
            {DRAWN_SCENE ? (
              <CameraScene cameraId={camera.id} stamp={camera.name} title={`Snapshot of ${camera.name} (generated placeholder)`} />
            ) : shape ? (
              // eslint-disable-next-line @next/next/no-img-element -- a picture inside this browser, nothing to optimise
              <img src={shape.url} alt={`Snapshot of ${camera.name}`} draggable={false} className="absolute inset-0 size-full" />
            ) : (
              <NoPicture loading={picture.isPending} why={picture.error?.message} />
            )}
            <svg
              ref={svgRef}
              viewBox={`0 0 ${area.w} ${area.h}`}
              className="absolute inset-0 size-full touch-none"
              onPointerUp={onCanvasClick}
              onPointerMove={onPointerMove}
            >
              {others.map((z) => (
                <g
                  key={z.id}
                  className={drawing ? "" : "cursor-pointer"}
                  onPointerUp={(e) => {
                    if (drawing) return;
                    e.stopPropagation();
                    start(z);
                  }}
                >
                  <ZoneShape zone={z} area={area} />
                </g>
              ))}
              {draft && draft.points.length > 0 && (
                <>
                  {drawing && !isLine(draft.kind) ? (
                    <polyline
                      points={draft.points.map(([x, y]) => `${x * area.w},${y * area.h}`).join(" ")}
                      fill="none"
                      strokeWidth="6"
                      style={{ stroke: ZONE_STYLE[draft.kind].color }}
                    />
                  ) : (
                    <ZoneShape zone={{ ...draft, name: draft.name || "New zone" }} selected showLabel={!drawing} area={area} />
                  )}
                  {draft.points.map(([x, y], i) => (
                    <circle
                      key={i}
                      cx={x * area.w}
                      cy={y * area.h}
                      r={i === 0 && drawing ? 18 : 14}
                      tabIndex={drawing ? -1 : 0}
                      role={drawing ? undefined : "button"}
                      aria-label={drawing ? undefined : `Corner ${i + 1} of ${draft.points.length}. Use the arrow keys to move it.`}
                      onKeyDown={(e) => nudge(i, e)}
                      onPointerDown={(e) => {
                        if (drawing) return;
                        e.stopPropagation();
                        setDragging(i);
                      }}
                      className={drawing ? "" : "cursor-move"}
                      strokeWidth="5"
                      style={{ fill: "#ffffff", stroke: ZONE_STYLE[draft.kind].color }}
                    />
                  ))}
                </>
              )}
            </svg>
          </div>
          <p className="mt-3 text-xs text-text-muted">{hint}</p>
          {shape && picture.isError && !picture.isFetching && (
            <p role="status" className="mt-1 text-xs text-text-muted">No new picture: {picture.error.message}</p>
          )}
        </Card>

        <Card>
          <h2 className="text-[15px] font-medium">Zone rules</h2>
          {!draft ? (
            <p className="mt-3 text-sm text-text-muted">Select a drawn zone or one in the list below, or add a new one.</p>
          ) : (
            <form
              className="mt-4 space-y-4"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate(draft);
              }}
            >
              {save.isError && !Object.keys(errors).length && <Alert tone="error">{errorMessage(save.error)}</Alert>}
              <TextField label="Name" value={draft.name} maxLength={60} error={errors.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Gate approach" />
              <SelectField label="Type" value={draft.kind} error={errors.kind} onChange={(e) => changeKind(e.target.value as ZoneKind)}>
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {ZONE_KIND_LABEL[k]}
                  </option>
                ))}
              </SelectField>
              <p className="text-xs text-text-muted">{ZONE_KIND_HELP[draft.kind]}</p>
              {isLine(draft.kind) && (
                <fieldset>
                  <legend className="mb-1 text-sm font-medium text-text">Crossing direction</legend>
                  <div className="space-y-1">
                    {(["in", "out", "both"] as const).map((d) => (
                      <label key={d} className="flex items-center gap-2 text-sm text-text">
                        <input type="radio" name="direction" value={d} checked={draft.direction === d} onChange={() => setDraft({ ...draft, direction: d })} className="size-4 accent-[var(--color-primary)]" />
                        {DIRECTION_LABEL[d]}
                      </label>
                    ))}
                  </div>
                  <p className="mt-1 text-xs text-text-muted">The arrow on the line points to the “in” side.</p>
                </fieldset>
              )}
              {errors.points && <Alert tone="error">{errors.points}</Alert>}
              <div className="flex flex-wrap gap-2 pt-2">
                <Button type="submit" loading={save.isPending} disabled={drawing || !complete(draft)}>
                  {draft.id ? "Save zone" : "Add zone"}
                </Button>
                <Button variant="secondary" onClick={() => { setDraft(null); setDrawing(false); }}>
                  Cancel
                </Button>
              </div>
              {drawing && <p className="text-xs text-text-muted">Finish the shape to save.</p>}
            </form>
          )}
        </Card>
      </div>

      {notice && (
        <Alert tone="success" className="mt-6">
          {notice}
        </Alert>
      )}

      <Card flush className="mt-6">
        <h2 className="border-b border-border px-4 py-3 text-[15px] font-medium">Saved zones and lines · {camera.name}</h2>
        {zones.length === 0 ? (
          <div className="p-8 text-center text-sm text-text-muted">
            <p className="font-medium text-text">No zones yet</p>
            <p className="mt-1">Without zones, detection covers the whole image.</p>
            <Button className="mt-4" onClick={() => start()}>
              <Plus className="size-4" aria-hidden="true" />
              Draw your first zone
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {zones.map((z, i) => (
              <li key={z.id} className={`flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 ${draft?.id === z.id ? "bg-surface-raised" : ""}`}>
                <span className="w-6 font-mono text-xs text-text-muted">{String(i + 1).padStart(2, "0")}</span>
                <span className="min-w-36 flex-1 font-medium text-text">{z.name}</span>
                <span className="w-36 text-sm text-text-muted">{ZONE_KIND_LABEL[z.kind]}</span>
                <span className="w-52 text-sm text-text-muted">{ruleSummary(z)}</span>
                <span className="flex gap-1">
                  <Button variant="ghost" onClick={() => start(z)} aria-label={`Edit ${z.name}`}>
                    Edit
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirmDelete(z)} aria-label={`Delete ${z.name}`} className="text-danger">
                    <Trash2 className="size-4" aria-hidden="true" />
                    Delete
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="border-t border-border px-4 py-3 text-xs text-text-muted">Events from these zones stay “potential” until you review them.</p>
      </Card>

      <ConfirmDialog
        open={confirmDelete !== null}
        title={`Delete “${confirmDelete?.name ?? ""}”?`}
        confirmLabel="Delete zone"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => confirmDelete && remove.mutate(confirmDelete)}
        onCancel={() => setConfirmDelete(null)}
      >
        The AI stops using this {confirmDelete && isLine(confirmDelete.kind) ? "line" : "zone"}. Past events keep their zone name.
      </ConfirmDialog>
    </>
  );
}

/** UE-09: the live view with the camera's zones drawn on top (toggle). */
function LiveWithZones({ camera, zones }: { camera: Camera; zones: Zone[] }) {
  const [show, setShow] = useState(true);
  return (
    <Card>
      <div className="max-w-sm">
        <Switch label="Show zones on the live view" description="Only on this screen. Recording is not affected." checked={show} onChange={setShow} />
      </div>
      <div className="relative mt-2 max-w-4xl">
        <LivePlayer
          key={camera.id}
          cameraId={camera.id}
          name={camera.name}
          location={camera.location_label}
          privacy={camera.privacy_mode}
          reason={camera.error_reason}
          unsupportedCodec={camera.unsupported_codec}
          drawOver={(size) => {
            // The same shape and the same centring as the video, so the zones stay on the picture.
            const area = areaFor(size.width, size.height);
            return (
              show && (
                <svg viewBox={`0 0 ${area.w} ${area.h}`} aria-hidden="true" data-testid="zone-overlay" className="pointer-events-none absolute inset-0 size-full">
                  <ZoneShapes zones={zones} area={area} />
                </svg>
              )
            );
          }}
        />
      </div>
      <ul className="mt-4 flex flex-wrap gap-4 text-xs text-text-muted" aria-label="Zone colours">
        {KINDS.map((k) => (
          <li key={k} className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-1 w-4 rounded-full" style={{ background: ZONE_STYLE[k].color }} />
            {ZONE_KIND_LABEL[k]}
          </li>
        ))}
      </ul>
    </Card>
  );
}

type View = "edit" | "live";

export function ZonesScreen() {
  const cameras = useQuery(camerasQuery);
  const [cameraId, setCameraId] = useState("");
  const [view, setView] = useState<View>("edit");
  const camera = cameras.data?.find((c) => c.id === cameraId) ?? cameras.data?.[0];
  const zones = useQuery({ ...zonesQuery(camera?.id), enabled: Boolean(camera) });

  return (
    <>
      <PageHeader title="Zones" description="Mark the areas and lines that matter at each camera." />
      {cameras.isError && <Alert tone="error">{errorMessage(cameras.error)}</Alert>}
      {cameras.isPending && <Skeleton className="aspect-video w-full max-w-4xl rounded-[var(--radius-card)]" />}
      {cameras.data?.length === 0 && (
        <Card className="text-center text-sm text-text-muted">
          <p className="font-medium text-text">No cameras yet</p>
          <p className="mt-1">Add a camera first, then draw its zones.</p>
        </Card>
      )}
      {camera && (
        <>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
            <SelectField label="Camera" className="w-64" value={camera.id} onChange={(e) => setCameraId(e.target.value)}>
              {cameras.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.location_label ? ` · ${c.location_label}` : ""}
                </option>
              ))}
            </SelectField>
            <PillTabs<View>
              label="View"
              value={view}
              onChange={setView}
              options={[
                { value: "edit", label: "Edit on snapshot" },
                { value: "live", label: "Live view with zones" },
              ]}
            />
          </div>
          {zones.isPending && <SkeletonRows rows={2} />}
          {zones.isError && <Alert tone="error">{errorMessage(zones.error)}</Alert>}
          {zones.data &&
            (view === "edit" ? (
              <ZoneEditor key={camera.id} camera={camera} zones={zones.data} />
            ) : (
              <LiveWithZones camera={camera} zones={zones.data} />
            ))}
        </>
      )}
    </>
  );
}
