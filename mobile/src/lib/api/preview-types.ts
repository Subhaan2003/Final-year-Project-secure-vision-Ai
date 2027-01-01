/**
 * API types for the preview screens (copied from web/src/lib/api/preview-types.ts).
 * The backend has no endpoints for them yet: like the web, the app answers these
 * requests on the phone with demo data (see src/mocks/preview.ts).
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
export type PipelineStatus = "running" | "stopped" | "error";

export interface CameraAiSettings {
  camera_id: string;
  /** PD-04 */
  sensitivity: Sensitivity;
  /** SA-08: off by default. */
  face_obscured: boolean;
  /** PD-06: reported by the on-premises machine. */
  pipeline: { status: PipelineStatus; message: string; since: string };
}
