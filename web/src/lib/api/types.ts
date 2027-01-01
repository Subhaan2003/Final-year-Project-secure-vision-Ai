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

/** Per-user settings that follow the user across logins and devices. */
export interface UserPreferences {
  /** LM-06: last chosen live-monitoring layout. */
  live_layout: "1x1" | "2x2";
}

/** GET /me */
export interface MeResponse {
  user: User;
  preferences: UserPreferences;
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

/** A Homeowner as seen by an Administrator (UP-02). */
export interface Homeowner extends User {
  role: "Homeowner";
  /** Set while the account is locked after failed sign-ins (UP-08). */
  locked_until: string | null;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface HomeownerListQuery {
  search?: string;
  status?: AccountStatus;
  page?: number;
}

/** POST /admin/homeowners — the system emails a set-password link. */
export interface CreateHomeownerRequest {
  full_name: string;
  email: string;
  phone: string;
}

/** PATCH /admin/homeowners/{id} */
export type UpdateHomeownerRequest = Partial<CreateHomeownerRequest>;

export type AuditAction =
  | "homeowner.created"
  | "homeowner.updated"
  | "homeowner.deactivated"
  | "homeowner.reactivated"
  | "homeowner.password_link_sent"
  | "homeowner.2fa_reset"
  | "camera.privacy_on"
  | "camera.privacy_off"
  | "settings.updated";

export interface AuditEntry {
  id: string;
  at: string;
  actor_id: string;
  actor_name: string;
  action: AuditAction;
  target_type: "user" | "settings" | "camera";
  target_id: string | null;
  target_label: string;
  /** For updates: { field: { from, to } }. */
  details: Record<string, unknown>;
}

export interface AuditLogQuery {
  target_id?: string;
  page?: number;
}

/** GET/PATCH /admin/settings (UP-06). Every change is audited. */
export interface PlatformSettings {
  retention_days: number;
  session_idle_timeout_minutes: number;
  alert_cooldown_minutes: number;
  updated_at: string;
  updated_by_name: string | null;
}

export type UpdateSettingsRequest = Partial<
  Pick<PlatformSettings, "retention_days" | "session_idle_timeout_minutes" | "alert_cooldown_minutes">
>;

/** PATCH /me (UP-05). Email can only be changed by an Administrator. */
export interface UpdateProfileRequest {
  full_name?: string;
  phone?: string;
}

/** POST /me/password (UP-05) */
export interface ChangePasswordRequest {
  current_password: string;
  new_password: string;
}

/** POST /me/totp/setup (UP-10): shown once, then confirmed with a code. */
export interface TotpSetupResponse {
  secret: string;
  otpauth_uri: string;
}

/** POST /me/totp/disable */
export interface DisableTotpRequest {
  password: string;
  code: string;
}

/** A Homeowner's property (UP-04). A Homeowner can have several. */
export interface Property {
  id: string;
  name: string;
  address: string;
  city: string;
  created_at: string;
  updated_at: string;
}

export interface PropertyRequest {
  name: string;
  address: string;
  city: string;
}

/** Result of the latest connection test (CM-03), run by the on-premises machine. */
export interface CameraTestResult {
  status: "pending" | "success" | "failed";
  message: string;
  requested_at: string;
  completed_at: string | null;
}

/**
 * A camera as returned to web/mobile clients. By design it has NO RTSP URL,
 * username or password fields: those are write-only (project security rule).
 */
export type CameraStatus = "online" | "offline" | "error";

/** CM-05: the four AI features, switchable per camera. */
export interface CameraAiFeatures {
  person_tracking: boolean;
  unauthorized_entry: boolean;
  suspicious_activity: boolean;
  fire_smoke: boolean;
}
export type CameraErrorReason =
  | "no_response"
  | "wrong_password"
  /** The machine reported before, but not in the last 2 minutes. */
  | "machine_offline"
  /** No machine has checked this camera yet. */
  | "waiting_for_machine";

export interface Camera {
  id: string;
  property_id: string;
  property_name: string;
  name: string;
  /** CM-07: e.g. "Gate", "Lawn", "Garage"; null when not set. */
  location_label: string | null;
  has_credentials: boolean;
  /** Reported by the on-premises machine (CM-04). */
  status: CameraStatus;
  /** Last time the on-premises machine received video from the camera. */
  last_seen_at: string | null;
  /** Simple reason when the camera is not online (CM-10). */
  error_reason: CameraErrorReason | null;
  /** The camera answers but sends this video format (e.g. "H.265") instead of H.264. */
  unsupported_codec: string | null;
  last_test: CameraTestResult | null;
  /** CM-05: which AI features are switched on for this camera. */
  ai_features: CameraAiFeatures;
  /** CM-09: live view and AI processing are stopped while this is on. */
  privacy_mode: boolean;
  /** Whether AI processing is running. Always false until a machine reports AI status. */
  ai_active: boolean;
  /** Latest request to change the connection details (CM-06). */
  connection_change: ConnectionChange | null;
  created_at: string;
  updated_at: string;
}

/** POST /cameras — credentials are sent once and never returned. */
export interface CreateCameraRequest {
  property_id: string;
  name: string;
  location_label?: string;
  rtsp_url: string;
  username: string;
  password: string;
}

/** PATCH /cameras/{id} — name, location and property. */
export interface UpdateCameraRequest {
  name?: string;
  location_label?: string;
  property_id?: string;
}

/**
 * POST /cameras/{id}/connection-change (CM-06): new details are tested by
 * the on-premises machine and replace the old ones only if the test passes.
 */
export interface ConnectionChangeRequest {
  rtsp_url: string;
  username: string;
  password: string;
}

export interface ConnectionChange {
  status: "pending" | "applied" | "rejected";
  message: string;
  requested_at: string;
  completed_at: string | null;
}

/**
 * POST /cameras/{id}/stream-session (LM-01). The browser gets ONLY a
 * short-lived token and the gateway URL, never the RTSP URL or credentials.
 */
export interface StreamSession {
  token: string;
  /** Lifetime in seconds (5 minutes = 300). */
  expires_in: number;
  expires_at: string;
  /** Where this camera's video is: the computer at home (https); a mock gateway in mock mode. */
  gateway_url: string;
  protocol: "hls" | "mock";
  /** Why there is no video; token and gateway_url are empty then. */
  problem?: "machine_offline" | "no_video_address" | null;
}

/** What the gate on the computer at home reports for a camera. */
export interface GatewayState {
  state: "starting" | "live" | "offline" | "error" | "refused";
}
