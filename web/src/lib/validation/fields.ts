import type { z } from "zod";

/**
 * Turns zod issues into { field: message } like the API's 422 details.
 * Nested fields use dots, e.g. "credentials.rtsp_url".
 */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.map(String).join(".") : "form";
    out[key] ??= issue.message;
  }
  return out;
}
