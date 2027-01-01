"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { refusedState, sessionProblem, type PictureSize } from "@/features/live/use-live-stream";
import { camerasApi } from "@/lib/api/endpoints/cameras";

export interface CameraPicture extends PictureSize {
  /** An address inside this browser; the picture is not stored anywhere else. */
  url: string;
}

const NOT_SET_UP = "The computer at home does not offer live video at the moment.";
const UNREACHABLE = "The computer at home cannot be reached. Check that it is on and that the camera service runs.";
const NO_PICTURE = "The camera sends no picture at the moment.";

/** Width and height of a JPEG, read by the browser. */
async function measure(url: string): Promise<PictureSize> {
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error(NO_PICTURE));
    image.src = url;
  });
  return { width: image.naturalWidth, height: image.naturalHeight };
}

/** One current picture, directly from the computer at home. Fails with a text for the user. */
async function takePicture(cameraId: string): Promise<CameraPicture> {
  const session = await camerasApi.streamSession(cameraId).catch((error: unknown) => {
    throw new Error(
      refusedState(error) === "privacy" ? "Privacy mode is on for this camera." : "The picture could not be requested.",
    );
  });
  const problem = sessionProblem(session);
  if (problem) throw new Error(problem === "home_unreachable" ? UNREACHABLE : NOT_SET_UP);
  const res = await fetch(`${session.gateway_url}/picture.jpg`, {
    headers: { Authorization: `Bearer ${session.token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => {
    throw new Error(UNREACHABLE);
  });
  if (!res.ok) throw new Error(res.status === 403 ? "Privacy mode is on for this camera." : NO_PICTURE);
  const url = URL.createObjectURL(await res.blob());
  try {
    return { url, ...(await measure(url)) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

/** The camera picture behind the zone editor (live mode). It changes only when the user asks for a new one. */
export function useCameraPicture(cameraId: string, enabled: boolean) {
  const query = useQuery({
    queryKey: ["camera-picture", cameraId],
    queryFn: () => takePicture(cameraId),
    enabled,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    structuralSharing: false,
  });
  const url = query.data?.url;
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  return query;
}
