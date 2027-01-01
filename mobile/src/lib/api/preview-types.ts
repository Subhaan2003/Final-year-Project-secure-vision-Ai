/**
 * API types for zones and AI settings, which the backend has (copied from
 * web/src/lib/api/preview-types.ts). In mock mode the in-app mock answers them
 * (see src/mocks/preview.ts).
 */

export type ZoneKind = "restricted" | "line" | "loitering" | "exclusion";
export type LineDirection = "in" | "out" | "both";
/** Points are fractions of the camera image (0–1), so they fit any size. */
export type Point = [number, number];

export interface Zone {
  id: string;
  camera_id: string;
  name: string;
  kind: ZoneKind;
  points: Point[];
  /** Boundary lines only: which crossing direction raises an event. */
  direction: LineDirection | null;
  created_at: string;
  updated_at: string;
}

export interface ZoneRequest {
  camera_id: string;
  name: string;
  kind: ZoneKind;
  points: Point[];
  direction: LineDirection | null;
}

export type Sensitivity = "low" | "medium" | "high";
/** "running" and "error" only when a machine reports its AI status; none does yet. */
export type PipelineStatus = "running" | "stopped" | "error" | "not_set_up";

export interface CameraAiSettings {
  camera_id: string;
  /** PD-04 */
  sensitivity: Sensitivity;
  /** SA-08: off by default. */
  face_obscured: boolean;
  /** PD-06. `since` is null when no machine reported it. */
  pipeline: { status: PipelineStatus; message: string; since: string | null };
}
