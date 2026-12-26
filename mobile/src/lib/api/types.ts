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

/**
 * POST /me/totp/setup (UP-10): a new secret, shown once on the setup screen and then
 * confirmed with a code. Never stored on the phone.
 */
export interface TotpSetupResponse {
  secret: string;
  otpauth_uri: string;
}

/** POST /me/totp/disable (UP-10): password and a current code. */
export interface DisableTotpRequest {
  password: string;
  code: string;
}

/** CM-04: status reported by the on-premises machine. */
export type CameraStatus = "online" | "offline" | "error";

/** CM-10: simple reason when a camera is not online. */
export type CameraErrorReason = "no_response" | "wrong_password";

/** CM-05: the four AI features, switchable per camera. */
export interface CameraAiFeatures {
  person_tracking: boolean;
  unauthorized_entry: boolean;
  suspicious_activity: boolean;
  fire_smoke: boolean;
}

/** Result of the latest connection test (CM-03), run by the on-premises machine. */
export interface CameraTestResult {
  status: "pending" | "success" | "failed";
  message: string;
  requested_at: string;
  completed_at: string | null;
}

/** Latest request to change the connection details (CM-06). */
export interface ConnectionChange {
  status: "pending" | "applied" | "rejected";
  message: string;
  requested_at: string;
  completed_at: string | null;
}

/**
 * A camera as returned to web/mobile clients. By design it has NO RTSP URL,
 * username or password fields: those are write-only (project security rule).
 */
export interface Camera {
  id: string;
  property_id: string;
  property_name: string;
  name: string;
  /** CM-07: e.g. "Gate", "Lawn", "Garage"; null when not set. */
  location_label: string | null;
  has_credentials: boolean;
  status: CameraStatus;
  /** Last time the on-premises machine received video from the camera. */
  last_seen_at: string | null;
  error_reason: CameraErrorReason | null;
  last_test: CameraTestResult | null;
  ai_features: CameraAiFeatures;
  /** CM-09: live view and AI processing are stopped while this is on. */
  privacy_mode: boolean;
  /** Whether AI processing is running (off in privacy mode or when not online). */
  ai_active: boolean;
  connection_change: ConnectionChange | null;
  created_at: string;
  updated_at: string;
}

/**
 * POST /cameras (CM-01). The RTSP URL, username and password are sent once and never
 * come back from the API.
 */
export interface NewCameraRequest {
  property_id: string;
  name: string;
  location_label?: string;
  rtsp_url: string;
  username: string;
  password: string;
}

/** PATCH /cameras/{id} (CM-02, CM-07): name, location and property only. */
export interface UpdateCameraRequest {
  name?: string;
  location_label?: string;
  property_id?: string;
}

/** POST /cameras/{id}/connection-change (CM-06): new, write-only connection details. */
export interface CameraConnectionRequest {
  rtsp_url: string;
  username: string;
  password: string;
}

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

/**
 * POST /cameras/{id}/stream-session (LM-01, LM-04). The app gets ONLY a short-lived
 * token and a gateway address: never the camera's RTSP URL or credentials.
 */
export interface StreamSession {
  token: string;
  /** Lifetime in seconds (5 minutes = 300). */
  expires_in: number;
  expires_at: string;
  /** Gateway address: a path on the API (test-pattern gateway) or a full URL (MediaMTX later). */
  gateway_url: string;
  /** "mock" = test pattern until MediaMTX is set up. */
  protocol: "webrtc" | "mock";
}

/** What the gateway reports for a stream (test-pattern gateway contract). */
export interface GatewayState {
  state: "live" | "offline" | "error";
}

/** PATCH /me/preferences (LM-06). */
export interface UpdatePreferencesRequest {
  live_layout: UserPreferences["live_layout"];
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

/** POST /admin/homeowners: the system emails a set-password link. */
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
