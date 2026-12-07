/**
 * API contract types shared by the web client and the mock API. The FastAPI
 * backend must return exactly these shapes. Each story adds its own types.
 *
 * Security rule: no response type may ever contain an RTSP URL or camera
 * credentials.
 */

export type Role = "Administrator" | "Homeowner";

/** invited = account created, password not set yet (set-password link sent). */
export type AccountStatus = "invited" | "active" | "deactivated";

export interface HealthResponse {
  status: "ok";
}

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

/** GET /me */
export interface MeResponse {
  user: User;
  /** Web idle timeout from the platform settings (UP-06). */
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

/** POST /auth/password/forgot */
export interface ForgotPasswordRequest {
  email: string;
}

/** POST /auth/password/verify — checks a reset/set link before showing the form. */
export interface PasswordTokenInfo {
  purpose: "reset" | "set";
  email: string;
}

/** POST /auth/password/reset */
export interface ResetPasswordRequest {
  token: string;
  new_password: string;
}
