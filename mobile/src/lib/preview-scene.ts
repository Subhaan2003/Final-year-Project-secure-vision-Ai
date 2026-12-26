/**
 * PREVIEW: which generated "camera image" a preview screen draws for a camera
 * (as web/src/lib/preview-scene.ts). Demo cameras are recognised by their id. In
 * live mode the preview uses the Homeowner's real cameras and records a scene for
 * each one here, so pictures and starter zones match.
 */
export type SceneKind = "gate" | "lawn" | "driveway";

const hints = new Map<string, SceneKind>();

export function sceneHint(cameraId: string): SceneKind | undefined {
  return hints.get(cameraId);
}

export function setSceneHint(cameraId: string, scene: SceneKind): void {
  hints.set(cameraId, scene);
}

/**
 * Picks a scene for each camera: by name first ("Front gate" → gate,
 * "Backyard" → lawn, "Driveway" → driveway), then the scenes not used yet,
 * in order.
 */
export function assignScenes(cameras: { id: string; name: string }[]): Map<string, SceneKind> {
  const byName = (name: string): SceneKind | null => {
    const n = name.toLowerCase();
    if (/gate|front|entrance|door/.test(n)) return "gate";
    if (/back|lawn|garden|yard/.test(n)) return "lawn";
    if (/drive|garage|car|parking/.test(n)) return "driveway";
    return null;
  };
  const result = new Map<string, SceneKind>();
  const used = new Set<SceneKind>();
  for (const c of cameras) {
    const kind = byName(c.name);
    if (kind) {
      result.set(c.id, kind);
      used.add(kind);
    }
  }
  const order: SceneKind[] = ["gate", "lawn", "driveway"];
  for (const c of cameras) {
    if (result.has(c.id)) continue;
    const next = order.find((k) => !used.has(k)) ?? "driveway";
    result.set(c.id, next);
    used.add(next);
  }
  return result;
}
