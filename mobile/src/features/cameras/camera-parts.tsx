import { StatusBadge } from "@/components/ui/status-badge";
import type { Camera, CameraErrorReason } from "@/lib/api/types";

/** How often camera screens refresh status from the API (same as web). */
export const CAMERA_STATUS_POLL_MS = 10_000;

export type CameraFilter = "all" | "online" | "offline" | "error" | "privacy";

/** Which filter a camera falls under. Privacy mode wins: it is off on purpose (CM-09). */
export function cameraState(camera: Pick<Camera, "status" | "privacy_mode">): Exclude<CameraFilter, "all"> {
  return camera.privacy_mode ? "privacy" : camera.status;
}

/** CM-04: live status reported by the on-premises machine. */
export function CameraStatusBadge({ camera }: { camera: Pick<Camera, "status" | "privacy_mode"> }) {
  return <StatusBadge kind={cameraState(camera)} />;
}

/** CM-10: plain-language reason, the same words as the web app. */
export const errorReasonText: Record<CameraErrorReason, { title: string; help: string }> = {
  no_response: {
    title: "No response",
    help: "The camera is not answering. Check that it has power and is connected to your home network.",
  },
  wrong_password: {
    title: "Wrong password",
    help: "The camera rejected the username or password. Update the connection details.",
  },
};

/** CM-03: result of the latest connection test, the same words as the web. */
export function CameraTestBadge({ test }: { test: Camera["last_test"] }) {
  if (!test) return <StatusBadge kind="untested" />;
  if (test.status === "pending") return <StatusBadge kind="testing" />;
  if (test.status === "success") return <StatusBadge kind="online" label="Connected" />;
  return <StatusBadge kind="error" label="Failed" />;
}
