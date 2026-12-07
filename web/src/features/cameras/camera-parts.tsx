"use client";

import type { FieldErrors, UseFormRegister } from "react-hook-form";
import { Badge } from "@/components/ui/card";
import { PasswordField, TextField } from "@/components/ui/field";
import type { CameraTestResult } from "@/lib/api/types";
import type { CameraCredentialsValues } from "@/lib/validation/camera";

export function CameraTestBadge({ test }: { test: CameraTestResult | null }) {
  if (!test) return <Badge>Not tested</Badge>;
  if (test.status === "pending") return <Badge tone="info">Testing…</Badge>;
  if (test.status === "success") return <Badge tone="success">Connected</Badge>;
  return <Badge tone="danger">Failed</Badge>;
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
        placeholder="rtsp://192.168.1.20:554/stream1"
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
