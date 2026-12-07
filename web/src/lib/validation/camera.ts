import { z } from "zod";

/**
 * Camera fields (CM-01/CM-02), shared by the forms and the mock API.
 * The RTSP URL, username and password are write-only: sent once, stored
 * encrypted by the backend, never returned to any client.
 */
export const cameraNameSchema = z
  .string()
  .trim()
  .min(2, "Enter a camera name (at least 2 characters), e.g. “Front gate”.")
  .max(60, "Use at most 60 characters.");

/** CM-07: where the camera is, e.g. "Gate", "Lawn", "Garage". Optional. */
export const locationLabelSchema = z.string().trim().max(40, "Use at most 40 characters.");

export const LOCATION_SUGGESTIONS = [
  "Gate",
  "Front door",
  "Driveway",
  "Lawn",
  "Garage",
  "Backyard",
  "Porch",
  "Side entrance",
] as const;

export const rtspUrlSchema = z
  .string()
  .trim()
  .min(1, "Enter the camera's RTSP address.")
  .max(500, "Use at most 500 characters.")
  .superRefine((value, ctx) => {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      ctx.addIssue({ code: "custom", message: "Enter a valid address, e.g. rtsp://<camera-ip>:554/stream1." });
      return;
    }
    if (url.protocol !== "rtsp:" && url.protocol !== "rtsps:") {
      ctx.addIssue({ code: "custom", message: "The address must start with rtsp:// or rtsps://." });
    } else if (!url.hostname) {
      ctx.addIssue({ code: "custom", message: "The address must include the camera's IP or host name." });
    } else if (url.username || url.password) {
      ctx.addIssue({
        code: "custom",
        message: "Remove the username and password from the address and enter them in their own fields.",
      });
    }
  });

export const cameraCredentialsSchema = z.object({
  rtsp_url: rtspUrlSchema,
  username: z.string().trim().min(1, "Enter the camera's username.").max(64, "Use at most 64 characters."),
  password: z.string().min(1, "Enter the camera's password.").max(128, "Use at most 128 characters."),
});

export const newCameraSchema = z
  .object({
    property_id: z.string().min(1, "Choose the property where this camera is installed."),
    name: cameraNameSchema,
    location_label: locationLabelSchema.optional(),
  })
  .extend(cameraCredentialsSchema.shape)
  .strict();

export type NewCameraValues = z.output<typeof newCameraSchema>;
export type CameraCredentialsValues = z.output<typeof cameraCredentialsSchema>;

/**
 * PATCH /cameras/{id}: name, location and property only. Connection details
 * change through POST /cameras/{id}/connection-change (CM-06).
 */
export const updateCameraSchema = z
  .object({
    name: cameraNameSchema.optional(),
    location_label: locationLabelSchema.optional(),
    property_id: z.string().min(1, "Choose one of your properties.").optional(),
  })
  .strict();

export const cameraDetailsSchema = z.object({
  name: cameraNameSchema,
  location_label: locationLabelSchema,
  property_id: z.string().min(1, "Choose one of your properties."),
});
export type CameraDetailsValues = z.output<typeof cameraDetailsSchema>;

/**
 * CM-08: canonical form of an RTSP address for duplicate checks. Scheme and
 * host are case-insensitive, the default port is implied, and a trailing
 * slash does not make a different stream.
 */
export function normalizeRtspUrl(value: string): string {
  const url = new URL(value.trim());
  const scheme = url.protocol.toLowerCase();
  const defaultPort = scheme === "rtsps:" ? "322" : "554";
  const port = url.port || defaultPort;
  const path = url.pathname.replace(/\/+$/, "") || "/";
  return `${scheme}//${url.hostname.toLowerCase()}:${port}${path}${url.search}`;
}
