import { ApiError } from "@/lib/api/errors";

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
}

/** Field errors from a 422/409 API response ({ details: { fields } }). */
export function apiFieldErrors(error: unknown): Record<string, string> {
  if (error instanceof ApiError) {
    const fields = error.details?.fields;
    if (fields && typeof fields === "object" && !Array.isArray(fields)) {
      return fields as Record<string, string>;
    }
  }
  return {};
}

export function errorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  return error instanceof ApiError ? error.message : fallback;
}
