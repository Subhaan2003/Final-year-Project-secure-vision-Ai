"use client";

import type { FieldErrors, UseFormRegister } from "react-hook-form";
import { StatusBadge } from "@/components/ui/status-badge";
import { PasswordField, TextField } from "@/components/ui/field";
import type { Camera, CameraErrorReason, CameraTestResult } from "@/lib/api/types";
import { LOCATION_SUGGESTIONS, type CameraCredentialsValues } from "@/lib/validation/camera";
import type { TextFieldProps } from "@/components/ui/field";

/** CM-04: live status reported by the on-premises machine. */
export function CameraStatusBadge({ camera }: { camera: Pick<Camera, "status" | "privacy_mode"> }) {
  // Privacy mode wins: the camera is deliberately not streaming (CM-09).
  if (camera.privacy_mode) return <StatusBadge kind="privacy" />;
  if (camera.status === "online") return <StatusBadge kind="online" />;
  if (camera.status === "offline") return <StatusBadge kind="offline" />;
  return <StatusBadge kind="error" />;
}

/** CM-10: plain-language reason and what to do about it. */
export const errorReasonText: Record<CameraErrorReason, { title: string; help: string }> = {
  no_response: {
    title: "No response",
    help: "The camera is not answering. Check that it has power and is connected to your home network.",
  },
  wrong_password: {
    title: "Wrong password",
    help: "The camera rejected the username or password. Update the connection details.",
  },
  machine_offline: {
    title: "No report from the on-premises machine",
    help: "The machine in your home has not reported for over 2 minutes, so the camera counts as offline. Check that the machine is on and connected to the internet.",
  },
  waiting_for_machine: {
    title: "Waiting for the on-premises machine",
    help: "The machine in your home has not checked this camera yet.",
  },
};

/** The camera works, but its video format cannot be used. */
export function unsupportedCodecText(codec: string): { title: string; help: string } {
  return {
    title: "Video format not supported",
    help: `This camera sends ${codec}. Change it to H.264 in the camera's settings.`,
  };
}

/** Why the camera is not online, or null when there is nothing to explain. */
export function cameraProblem(camera: Pick<Camera, "error_reason" | "unsupported_codec">) {
  if (camera.unsupported_codec) return unsupportedCodecText(camera.unsupported_codec);
  return camera.error_reason ? errorReasonText[camera.error_reason] : null;
}

/** How often camera screens refresh status from the API. */
export const CAMERA_STATUS_POLL_MS = 10_000;

export function CameraTestBadge({ test }: { test: CameraTestResult | null }) {
  if (!test) return <StatusBadge kind="untested" />;
  if (test.status === "pending") return <StatusBadge kind="testing" />;
  if (test.status === "success") return <StatusBadge kind="online" label="Connected" />;
  return <StatusBadge kind="error" label="Failed" />;
}

/**
 * RTSP address, username and password inputs. Values are sent to the API
 * once and never shown again, so these fields always start empty.
 */
export function CredentialFields<T extends CameraCredentialsValues>({
  register,
  errors,
}: {
  register: UseFormRegister<T>;
  errors: FieldErrors<T>;
}) {
  // The generic keeps this usable by forms that contain other fields too.
  const reg = register as unknown as UseFormRegister<CameraCredentialsValues>;
  const err = errors as FieldErrors<CameraCredentialsValues>;
  return (
    <>
      <TextField
        label="RTSP address"
        placeholder="rtsp://<camera-ip>:554/stream1"
        autoComplete="off"
        spellCheck={false}
        hint="Find this in your camera's manual or app. Do not include the username or password."
        error={err.rtsp_url?.message}
        {...reg("rtsp_url")}
      />
      <TextField
        label="Camera username"
        autoComplete="off"
        spellCheck={false}
        error={err.username?.message}
        {...reg("username")}
      />
      <PasswordField
        label="Camera password"
        autoComplete="new-password"
        error={err.password?.message}
        {...reg("password")}
      />
    </>
  );
}

export const credentialsNotice =
  "The RTSP address, username and password are sent once to the server and stored encrypted. " +
  "They are never shown again — to change them, replace them.";

/** CM-07: location label input with common suggestions. */
export function LocationField(props: Omit<TextFieldProps, "label" | "list">) {
  return (
    <>
      <TextField
        label="Location"
        placeholder="e.g. Gate"
        autoComplete="off"
        list="camera-location-suggestions"
        hint="Optional. Shown in the camera list and live view."
        {...props}
      />
      <datalist id="camera-location-suggestions">
        {LOCATION_SUGGESTIONS.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
    </>
  );
}
