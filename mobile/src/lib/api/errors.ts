/**
 * Error codes shared by the web client, the mobile app, the mock API and the FastAPI backend.
 * Backend error body: { "error": { "code": "...", "message": "...", "details": {...} } }
 * Copied from web/src/lib/api/errors.ts: keep the two files in step.
 */
export type ApiErrorCode =
  | "NETWORK_ERROR"
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "ACCOUNT_LOCKED"
  | "INVALID_CREDENTIALS"
  | "ACCOUNT_DEACTIVATED"
  | "INVALID_TOTP_CODE"
  | "MFA_EXPIRED"
  | "TOKEN_INVALID"
  | "TOKEN_EXPIRED"
  | "EMAIL_TAKEN"
  | "INVALID_CURRENT_PASSWORD"
  | "DUPLICATE_STREAM"
  | "PRIVACY_MODE"
  | "STREAM_TOKEN_INVALID"
  | "SERVER_ERROR"
  | "UNKNOWN_ERROR";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function codeForStatus(status: number): ApiErrorCode {
  if (status === 400 || status === 422) return "VALIDATION_ERROR";
  if (status === 401) return "UNAUTHORIZED";
  if (status === 403) return "FORBIDDEN";
  if (status === 404) return "NOT_FOUND";
  if (status === 409) return "CONFLICT";
  if (status === 423) return "ACCOUNT_LOCKED";
  if (status >= 500) return "SERVER_ERROR";
  return "UNKNOWN_ERROR";
}

/**
 * Builds an ApiError from a failed response body. Understands our own error
 * shape and FastAPI's default `{ "detail": ... }` shape as a fallback.
 */
export function toApiError(status: number, body: unknown): ApiError {
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    const err = b.error as ApiErrorBody["error"] | undefined;
    if (err && typeof err.code === "string" && typeof err.message === "string") {
      return new ApiError(status, err.code, err.message, err.details);
    }
    if (typeof b.detail === "string") {
      return new ApiError(status, codeForStatus(status), b.detail);
    }
    if (Array.isArray(b.detail)) {
      return new ApiError(status, "VALIDATION_ERROR", "Some fields are invalid.", {
        fields: b.detail,
      });
    }
  }
  return new ApiError(status, codeForStatus(status), `Request failed with status ${status}.`);
}
