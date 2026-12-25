/**
 * API contract types used by the mobile app. Copied from web/src/lib/api/types.ts
 * (the FastAPI backend returns exactly these shapes): keep them in step.
 *
 * Security rule: no response type may ever contain an RTSP URL or camera credentials.
 */

export type Role = "Administrator" | "Homeowner";

/** invited = account created, password not set yet (set-password link sent). */
export type AccountStatus = "invited" | "active" | "deactivated";

export interface TokenResponse {
  access_token: string;
  token_type: "bearer";
  /** Lifetime of the access token in seconds (15 minutes = 900). */
  expires_in: number;
}

export interface User {
  id: string;
  role: Role;
  full_name: string;
  email: string;
  phone: string;
  status: AccountStatus;
  totp_enabled: boolean;
  created_at: string;
}

export interface UserPreferences {
  live_layout: "1x1" | "2x2";
}

/** GET /me */
export interface MeResponse {
  user: User;
  preferences: UserPreferences;
  session_idle_timeout_minutes: number;
}

/** POST /auth/login */
export interface LoginRequest {
  email: string;
  password: string;
}

export type LoginResponse =
  | ({ status: "ok"; user: User } & TokenResponse)
  | { status: "totp_required"; mfa_token: string };

/** POST /auth/login/totp */
export interface TotpLoginRequest {
  mfa_token: string;
  code: string;
}
