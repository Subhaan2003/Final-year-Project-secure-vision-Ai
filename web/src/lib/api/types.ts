/**
 * API contract types shared by the web client and the mock API. The FastAPI
 * backend must return exactly these shapes. Each story adds its own types.
 *
 * Security rule: no response type may ever contain an RTSP URL or camera
 * credentials.
 */

export type Role = "Administrator" | "Homeowner";

export interface HealthResponse {
  status: "ok";
}

export interface TokenResponse {
  access_token: string;
  token_type: "bearer";
  /** Lifetime of the access token in seconds (15 minutes = 900). */
  expires_in: number;
}
