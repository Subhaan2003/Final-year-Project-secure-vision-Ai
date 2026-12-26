/**
 * Mock API for EXPO_PUBLIC_API_MODE=mock. It answers inside the app, with the same
 * demo accounts and rules as the web mock (web/src/mocks): 5 wrong passwords or 2FA
 * codes lock an account for 15 minutes, 2FA sign-in steps expire after 5 minutes and
 * access tokens after 15 minutes. Data is in memory and resets when the app reloads.
 *
 * MOCK ONLY: passwords are plain text here. The real backend never stores them.
 */
import { z } from "zod";
import type {
  AuditAction,
  AuditEntry,
  Camera,
  Homeowner,
  Page,
  PlatformSettings,
  LoginResponse,
  MeResponse,
  Property,
  Role,
  StreamSession,
  TokenResponse,
  TotpSetupResponse,
  User,
} from "@/lib/api/types";
import { passwordProblem, profileSchema } from "@/lib/validation/account";
import { aiFeaturesSchema, DEFAULT_AI_FEATURES } from "@/lib/validation/ai";
import { cameraCredentialsSchema, newCameraSchema, normalizeRtspUrl, parseRtspUrl, updateCameraSchema } from "@/lib/validation/camera";
import { homeownerSchema } from "@/lib/validation/homeowner";
import { propertySchema } from "@/lib/validation/property";
import { settingsSchema } from "@/lib/validation/settings";
import { isPreviewPath, previewRoute, resetPreviewData, type PreviewCamera } from "./preview";
import { generateTotpSecret, otpauthUri, verifyTotp } from "./totp";

const MINUTE = 60_000;
export const MAX_FAILED_LOGINS = 5;
export const LOCK_DURATION_MS = 15 * MINUTE;
export const MFA_TOKEN_TTL_MS = 5 * MINUTE;
export const ACCESS_TOKEN_TTL_MS = 15 * MINUTE;
/** Project rule: live-view tokens live for 5 minutes. */
export const STREAM_TOKEN_TTL_MS = 5 * MINUTE;

/** Demo accounts: the same as the web mock (web/README.md). */
export const SEED_PASSWORDS = { admin: "Admin@12345", homeowner: "Homeowner@123" } as const;
export const SEED_TOTP_SECRET = "JBSWY3DPEHPK3PXP";

/** Lets tests move time forward. */
export const clock = { now: () => Date.now() };

interface MockUser extends User {
  password: string;
  totp_secret: string | null;
  /** UP-10: a secret from setup that has not been confirmed with a code yet. */
  totp_pending_secret: string | null;
  failed_login_count: number;
  locked_until: number | null;
  live_layout: "1x1" | "2x2";
}

/** How the simulated on-premises machine sees a camera (as in web/src/mocks/db.ts). */
export type CameraHealth = "ok" | "no_response" | "auth_failed";

interface MockProperty {
  id: string;
  owner_id: string;
  name: string;
  address: string;
  city: string;
  created_at: number;
  updated_at: number;
}

/**
 * A mock camera. MOCK ONLY: like the web mock, it keeps the RTSP URL and credentials
 * in memory to stand in for the server, which stores them encrypted. toCamera() never
 * returns them, the same as the real API.
 */
interface MockCamera {
  id: string;
  owner_id: string;
  property_id: string;
  name: string;
  location_label: string | null;
  privacy_mode: boolean;
  ai_features: Camera["ai_features"];
  rtsp_url: string;
  username: string;
  password: string;
  health: CameraHealth;
  health_changed_at: number;
  /** CM-03: the latest test by the (simulated) on-premises machine. */
  last_test: { requested_at: number; completes_at: number; outcome: "success" | "failed"; message: string } | null;
  /** CM-06: new connection details waiting for the on-premises machine's test. */
  connection_change: {
    candidate: { rtsp_url: string; username: string; password: string } | null;
    requested_at: number;
    completes_at: number;
    outcome: "success" | "failed";
    message: string;
    settled: boolean;
  } | null;
  /** Tests: the gateway cannot be reached for this camera (a network interruption, LM-08). */
  gateway_down: boolean;
  created_at: number;
  updated_at: number;
}

interface MockDb {
  users: MockUser[];
  properties: MockProperty[];
  cameras: MockCamera[];
  accessTokens: { token: string; user_id: string; expires_at: number }[];
  mfaTokens: { token: string; user_id: string; expires_at: number }[];
  streamTokens: { token: string; camera_id: string; user_id: string; expires_at: number }[];
  /** UP-07: who a reset link was sent to (stands in for the email outbox; never returned by the API). */
  passwordLinks: { user_id: string; kind: "reset" | "set"; at: number }[];
  /** UP-02 / UP-06 / CM-09: audit log, newest first (as web/src/mocks/audit.ts). */
  audit: AuditEntry[];
  /** UP-06: platform settings. */
  settings: {
    retention_days: number;
    session_idle_timeout_minutes: number;
    alert_cooldown_minutes: number;
    updated_at: number;
    updated_by: string | null;
  };
}

let db: MockDb = seed();

function seed(): MockDb {
  const t = clock.now();
  const created_at = new Date(t).toISOString();
  const property = (id: string, owner_id: string, name: string, address: string, city: string): MockProperty => ({
    id,
    owner_id,
    name,
    address,
    city,
    created_at: t,
    updated_at: t,
  });
  const camera = (
    id: string,
    property_id: string,
    name: string,
    location_label: string,
    ai_features: Camera["ai_features"],
    rtsp_url: string,
    password: string,
  ): MockCamera => ({
    id,
    owner_id: "usr_ayesha",
    property_id,
    name,
    location_label,
    privacy_mode: false,
    ai_features,
    rtsp_url,
    username: "viewer",
    password,
    health: "ok",
    health_changed_at: t,
    last_test: null,
    connection_change: null,
    gateway_down: false,
    created_at: t,
    updated_at: t,
  });
  const user = (id: string, role: Role, full_name: string, email: string, phone: string): MockUser => ({
    id,
    role,
    full_name,
    email,
    phone,
    status: "active",
    totp_enabled: false,
    created_at,
    password: role === "Administrator" ? SEED_PASSWORDS.admin : SEED_PASSWORDS.homeowner,
    totp_secret: null,
    totp_pending_secret: null,
    failed_login_count: 0,
    locked_until: null,
    live_layout: "2x2",
  });
  return {
    users: [
      user("usr_admin", "Administrator", "Platform Administrator", "admin@securevision.test", ""),
      user("usr_ayesha", "Homeowner", "Ayesha Khan", "ayesha@example.com", "+92 300 1234567"),
      {
        ...user("usr_bilal", "Homeowner", "Bilal Ahmed", "bilal@example.com", "+92 321 5550101"),
        totp_enabled: true,
        totp_secret: SEED_TOTP_SECRET,
      },
      {
        ...user("usr_sara", "Homeowner", "Sara Malik", "sara@example.com", "+92 333 7654321"),
        status: "deactivated",
      },
    ],
    // The same demo properties and cameras as the web mock (web/src/mocks/db.ts).
    properties: [
      property("prp_ayesha_home", "usr_ayesha", "Home", "House 12, Street 4, DHA Phase 5", "Lahore"),
      property("prp_ayesha_parents", "usr_ayesha", "Parents' house", "45-B, Block C, Model Town", "Lahore"),
      property("prp_bilal_home", "usr_bilal", "Home", "House 7, Street 22, F-8/3", "Islamabad"),
    ],
    cameras: [
      camera("cam_front_gate", "prp_ayesha_home", "Front gate", "Gate", {
        person_tracking: true,
        unauthorized_entry: true,
        suspicious_activity: true,
        fire_smoke: true,
      }, "rtsp://192.168.1.20:554/stream1", "cam-pass-1"),
      camera("cam_backyard", "prp_ayesha_home", "Backyard", "Lawn", {
        person_tracking: true,
        unauthorized_entry: false,
        suspicious_activity: false,
        fire_smoke: true,
      }, "rtsp://192.168.1.21:554/stream1", "cam-pass-2"),
    ],
    accessTokens: [],
    mfaTokens: [],
    streamTokens: [],
    passwordLinks: [],
    audit: [],
    settings: {
      retention_days: 30,
      session_idle_timeout_minutes: 30,
      alert_cooldown_minutes: 5,
      updated_at: t,
      updated_by: null,
    },
  };
}

/**
 * Changes a demo camera, e.g. to show it offline (used by tests). The web app has
 * mock tools for this; the phone does not.
 */
export function updateMockCamera(
  id: string,
  change: Partial<Pick<MockCamera, "health" | "health_changed_at" | "privacy_mode" | "location_label" | "gateway_down">>,
): void {
  const cam = db.cameras.find((c) => c.id === id);
  if (!cam) throw new Error(`No mock camera ${id}`);
  if (change.health && change.health !== cam.health && change.health_changed_at === undefined) {
    cam.health_changed_at = clock.now();
  }
  Object.assign(cam, change);
}

function toProperty(p: MockProperty): Property {
  return {
    id: p.id,
    name: p.name,
    address: p.address,
    city: p.city,
    created_at: new Date(p.created_at).toISOString(),
    updated_at: new Date(p.updated_at).toISOString(),
  };
}

let nextId = 1;

/** How long the simulated on-premises machine takes to report a result (as on the web). */
export const SIMULATED_TEST_MS = 2000;

/**
 * MOCK ONLY: stands in for the on-premises machine, which opens the RTSP stream on the
 * home network and reports to the backend (team decision for CM-03). Demo rules, as on
 * the web: a host containing "unreachable" or ending in ".invalid" does not respond; the
 * password "wrong" is rejected; anything else connects.
 */
function probeCamera(details: { rtsp_url: string; password: string }): CameraHealth {
  const host = parseRtspUrl(details.rtsp_url)?.hostname ?? "";
  if (host.includes("unreachable") || host.endsWith(".invalid")) return "no_response";
  if (details.password === "wrong") return "auth_failed";
  return "ok";
}

const testMessages: Record<CameraHealth, string> = {
  ok: "The on-premises machine connected to the camera stream.",
  no_response: "The camera did not respond to the on-premises machine (connection timed out).",
  auth_failed: "The camera rejected the username or password.",
};

function setHealth(c: MockCamera, health: CameraHealth): void {
  if (c.health === health) return;
  c.health = health;
  c.health_changed_at = clock.now();
}

/** CM-06: once tested, apply new details on success or drop them on failure. */
function settleConnectionChange(c: MockCamera): void {
  const change = c.connection_change;
  if (!change || change.settled || clock.now() < change.completes_at) return;
  if (change.outcome === "success" && change.candidate) {
    Object.assign(c, change.candidate);
    setHealth(c, "ok");
    c.last_test = {
      requested_at: change.requested_at,
      completes_at: change.completes_at,
      outcome: "success",
      message: testMessages.ok,
    };
    c.updated_at = change.completes_at;
  }
  change.candidate = null; // never keep untested or rejected secrets around
  change.settled = true;
}

function toConnectionChange(c: MockCamera): Camera["connection_change"] {
  const change = c.connection_change;
  if (!change) return null;
  const status = !change.settled ? "pending" : change.outcome === "success" ? "applied" : "rejected";
  return {
    status,
    message:
      status === "pending"
        ? "The on-premises machine is testing the new connection details…"
        : status === "applied"
          ? "The new connection details passed the test and are now in use."
          : `The new details failed the test: ${change.message} Your current connection details were kept.`,
    requested_at: new Date(change.requested_at).toISOString(),
    completed_at: change.settled ? new Date(change.completes_at).toISOString() : null,
  };
}

/**
 * CM-08: the same stream may not be added twice at one property (homes reuse private
 * IPs, so the check is per property). Names the existing camera, never the address.
 */
function duplicateStream(propertyId: string, rtspUrl: string, exceptCameraId?: string): Response | null {
  const wanted = normalizeRtspUrl(rtspUrl);
  const existing = db.cameras.find(
    (c) => c.property_id === propertyId && c.id !== exceptCameraId && normalizeRtspUrl(c.rtsp_url) === wanted,
  );
  if (!existing) return null;
  const property = db.properties.find((p) => p.id === propertyId);
  const message = `This stream is already added as “${existing.name}” at ${property?.name ?? "this property"}. Nothing was saved.`;
  return apiError(409, "DUPLICATE_STREAM", message, { fields: { rtsp_url: message } });
}

const choosePropertyError = { property_id: "Choose one of your properties." };

/** Public view of a camera, worked out like web/src/mocks/handlers/cameras.ts toCamera(). */
function toCamera(c: MockCamera): Camera {
  settleConnectionChange(c);
  const property = db.properties.find((p) => p.id === c.property_id);
  const t = c.last_test;
  const done = t !== null && clock.now() >= t.completes_at;
  return {
    id: c.id,
    property_id: c.property_id,
    property_name: property?.name ?? "",
    name: c.name,
    location_label: c.location_label,
    has_credentials: Boolean(c.rtsp_url && c.username && c.password),
    status: c.health === "ok" ? "online" : c.health === "no_response" ? "offline" : "error",
    // While streaming the camera is seen continuously; otherwise when it stopped.
    last_seen_at: new Date(c.health === "ok" ? clock.now() : c.health_changed_at).toISOString(),
    error_reason: c.health === "no_response" ? "no_response" : c.health === "auth_failed" ? "wrong_password" : null,
    last_test: t && {
      status: done ? t.outcome : "pending",
      message: done ? t.message : "Waiting for the on-premises machine to test the camera…",
      requested_at: new Date(t.requested_at).toISOString(),
      completed_at: done ? new Date(t.completes_at).toISOString() : null,
    },
    ai_features: { ...c.ai_features },
    privacy_mode: c.privacy_mode,
    ai_active: !c.privacy_mode && c.health === "ok" && Object.values(c.ai_features).some(Boolean),
    connection_change: toConnectionChange(c),
    created_at: new Date(c.created_at).toISOString(),
    updated_at: new Date(c.updated_at).toISOString(),
  };
}

/** UP-02: a Homeowner as an Administrator sees them (lock shown only while it lasts). */
function toHomeowner(u: MockUser): Homeowner {
  return {
    ...(toUser(u) as Homeowner),
    locked_until: u.locked_until !== null && u.locked_until > clock.now() ? new Date(u.locked_until).toISOString() : null,
  };
}

/** Appends an audit-log entry, newest first (as web/src/mocks/audit.ts). */
function addAudit(
  actor: MockUser,
  action: AuditAction,
  target: { type: AuditEntry["target_type"]; id: string | null; label: string },
  details: Record<string, unknown> = {},
): void {
  db.audit.unshift({
    id: `aud_${nextId++}`,
    at: new Date(clock.now()).toISOString(),
    actor_id: actor.id,
    actor_name: actor.full_name,
    action,
    target_type: target.type,
    target_id: target.id,
    target_label: target.label,
    details,
  });
}

/** { field: { from, to } } for fields whose value changed. */
function diff<T extends object>(before: T, after: Partial<T>): Record<string, unknown> {
  const changes: Record<string, unknown> = {};
  for (const key of Object.keys(after) as (keyof T)[]) {
    if (after[key] !== undefined && after[key] !== before[key]) {
      changes[key as string] = { from: before[key], to: after[key] };
    }
  }
  return changes;
}

export const ADMIN_PAGE_SIZE = 20;

function paginate<T>(items: T[], pageParam: string | null): Page<T> {
  const page = Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1);
  return {
    items: items.slice((page - 1) * ADMIN_PAGE_SIZE, page * ADMIN_PAGE_SIZE),
    total: items.length,
    page,
    page_size: ADMIN_PAGE_SIZE,
  };
}

function toSettings(): PlatformSettings {
  const st = db.settings;
  return {
    retention_days: st.retention_days,
    session_idle_timeout_minutes: st.session_idle_timeout_minutes,
    alert_cooldown_minutes: st.alert_cooldown_minutes,
    updated_at: new Date(st.updated_at).toISOString(),
    updated_by_name: db.users.find((u) => u.id === st.updated_by)?.full_name ?? null,
  };
}

/**
 * UP-02 / UP-06 / UP-09 / UP-10: Administrator routes, the same rules, messages and
 * audit entries as web/src/mocks/handlers/homeowners.ts and settings.ts.
 */
function adminRoute(
  method: string,
  path: string,
  headers: Headers,
  body: Record<string, unknown>,
  query: URLSearchParams,
): Response | null {
  if (!path.startsWith("/admin/")) return null;
  const admin = authenticate(headers, "Administrator");
  if (admin instanceof Response) return admin;

  const target = (u: MockUser) => ({ type: "user" as const, id: u.id, label: `${u.full_name} (${u.email})` });
  const emailTaken = () =>
    apiError(409, "EMAIL_TAKEN", "An account with this email already exists.", {
      fields: { email: "An account with this email already exists." },
    });

  if (path === "/admin/settings") {
    if (method === "GET") return json(200, toSettings());
    if (method === "PATCH") {
      const parsed = settingsSchema.partial().strict().safeParse(body);
      if (!parsed.success) return validationError(zodFields(parsed.error.issues));
      const changes = diff(db.settings, parsed.data);
      if (Object.keys(changes).length > 0) {
        Object.assign(db.settings, parsed.data, { updated_at: clock.now(), updated_by: admin.id });
        addAudit(admin, "settings.updated", { type: "settings", id: null, label: "Platform settings" }, changes);
      }
      return json(200, toSettings());
    }
  }

  if (method === "GET" && path === "/admin/audit-log") {
    const targetId = query.get("target_id");
    const items = db.audit.filter((e) => !targetId || e.target_id === targetId);
    return json(200, paginate(items, query.get("page")));
  }

  if (path === "/admin/homeowners") {
    if (method === "GET") {
      const search = (query.get("search") ?? "").trim().toLowerCase();
      const status = query.get("status");
      const items = db.users
        .filter((u) => u.role === "Homeowner")
        .filter((u) => !status || u.status === status)
        .filter((u) => !search || [u.full_name, u.email, u.phone].some((v) => v.toLowerCase().includes(search)))
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.full_name.localeCompare(b.full_name))
        .map(toHomeowner);
      return json(200, paginate(items, query.get("page")));
    }
    if (method === "POST") {
      const parsed = homeownerSchema.safeParse(body);
      if (!parsed.success) return validationError(zodFields(parsed.error.issues));
      if (db.users.some((u) => u.email === parsed.data.email)) return emailTaken();
      const user: MockUser = {
        id: `usr_new_${nextId++}`,
        role: "Homeowner",
        ...parsed.data,
        status: "invited",
        totp_enabled: false,
        created_at: new Date(clock.now()).toISOString(),
        password: "", // none yet: the Homeowner sets it from the emailed link
        totp_secret: null,
        totp_pending_secret: null,
        failed_login_count: 0,
        locked_until: null,
        live_layout: "2x2",
      };
      db.users.push(user);
      db.passwordLinks.push({ user_id: user.id, kind: "set", at: clock.now() });
      addAudit(admin, "homeowner.created", target(user), { ...parsed.data });
      return json(201, toHomeowner(user));
    }
  }

  const m = path.match(/^\/admin\/homeowners\/([^/]+)(\/deactivate|\/reactivate|\/reset-2fa|\/send-password-link)?$/);
  if (!m) return apiError(404, "NOT_FOUND", "Not found.");
  const user = db.users.find((u) => u.id === decodeURIComponent(m[1]) && u.role === "Homeowner");
  if (!user) return notFound();
  const action = m[2] ?? "";

  if (method === "GET" && action === "") return json(200, toHomeowner(user));

  if (method === "PATCH" && action === "") {
    const parsed = homeownerSchema.partial().safeParse(body);
    if (!parsed.success) return validationError(zodFields(parsed.error.issues));
    const changes = parsed.data;
    if (changes.email && changes.email !== user.email && db.users.some((u) => u.email === changes.email)) {
      return emailTaken();
    }
    const details = diff(user, changes);
    if (Object.keys(details).length > 0) {
      Object.assign(user, changes);
      addAudit(admin, "homeowner.updated", target(user), details);
    }
    return json(200, toHomeowner(user));
  }

  if (method !== "POST") return apiError(404, "NOT_FOUND", "Not found.");

  if (action === "/deactivate") {
    if (user.status === "deactivated") return apiError(409, "CONFLICT", "This account is already deactivated.");
    user.status = "deactivated";
    db.accessTokens = db.accessTokens.filter((t) => t.user_id !== user.id);
    db.mfaTokens = db.mfaTokens.filter((t) => t.user_id !== user.id);
    addAudit(admin, "homeowner.deactivated", target(user));
    return json(200, toHomeowner(user));
  }
  if (action === "/reactivate") {
    if (user.status !== "deactivated") return apiError(409, "CONFLICT", "This account is not deactivated.");
    // Back to active, or to invited if they never set a password.
    user.status = user.password ? "active" : "invited";
    user.failed_login_count = 0;
    user.locked_until = null;
    addAudit(admin, "homeowner.reactivated", target(user));
    return json(200, toHomeowner(user));
  }
  if (action === "/reset-2fa") {
    if (!user.totp_enabled) {
      return apiError(409, "CONFLICT", "Two-factor authentication is already off for this account.");
    }
    user.totp_enabled = false;
    user.totp_secret = null;
    user.totp_pending_secret = null;
    db.mfaTokens = db.mfaTokens.filter((t) => t.user_id !== user.id);
    addAudit(admin, "homeowner.2fa_reset", target(user));
    return json(200, toHomeowner(user));
  }
  // send-password-link
  if (user.status !== "invited") {
    return apiError(409, "CONFLICT", "This Homeowner has already set a password. They can use “Forgot password”.");
  }
  db.passwordLinks.push({ user_id: user.id, kind: "set", at: clock.now() });
  addAudit(admin, "homeowner.password_link_sent", target(user));
  return new Response(null, { status: 204 });
}

/** Tests: the password links the mock "emailed" (who and when, never a token). */
export function sentPasswordLinks(): { email: string; kind: "reset" | "set"; at: number }[] {
  return db.passwordLinks.map((l) => ({
    email: db.users.find((u) => u.id === l.user_id)?.email ?? "",
    kind: l.kind,
    at: l.at,
  }));
}

/** Puts the demo data back (used by tests). */
export function resetMockDb(): void {
  db = seed();
  resetPreviewData();
}

function newToken(): string {
  let out = "";
  for (let i = 0; i < 4; i++) out += Math.random().toString(36).slice(2);
  return out;
}

function toUser(u: MockUser): User {
  const { id, role, full_name, email, phone, status, totp_enabled, created_at } = u;
  return { id, role, full_name, email, phone, status, totp_enabled, created_at };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function apiError(status: number, code: string, message: string, details?: Record<string, unknown>): Response {
  return json(status, { error: { code, message, ...(details ? { details } : {}) } });
}

const notFound = () => apiError(404, "NOT_FOUND", "Not found.");

function validationError(fields: Record<string, string>): Response {
  return apiError(422, "VALIDATION_ERROR", "Some fields are invalid.", { fields });
}

function zodFields(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of issues) fields[issue.path.map(String).join(".") || "form"] ??= issue.message;
  return fields;
}

function meResponse(user: MockUser): MeResponse {
  return {
    user: toUser(user),
    preferences: { live_layout: user.live_layout },
    session_idle_timeout_minutes: db.settings.session_idle_timeout_minutes,
  };
}

/** Test-pattern gateway path, as the backend gives it (a path on the API server, not a full URL). */
const gatewayPath = (cameraId: string) => `/api/v1/gateway/test-pattern/${encodeURIComponent(cameraId)}`;

function bearer(headers: Headers): string {
  const header = headers.get("Authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

const invalidCredentials = () => apiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
const mfaExpired = () => apiError(401, "MFA_EXPIRED", "Your sign-in attempt has expired. Please sign in again.");

function lockedResponse(user: MockUser): Response {
  return apiError(423, "ACCOUNT_LOCKED", "This account is temporarily locked after too many failed sign-in attempts.", {
    locked_until: new Date(user.locked_until!).toISOString(),
  });
}

function checkLocked(user: MockUser): Response | null {
  if (user.locked_until === null) return null;
  if (user.locked_until > clock.now()) return lockedResponse(user);
  user.locked_until = null;
  user.failed_login_count = 0;
  return null;
}

/** A wrong password or 2FA code. The 5th locks the account and cancels pending 2FA steps. */
function recordFailure(user: MockUser): Response | null {
  user.failed_login_count += 1;
  if (user.failed_login_count < MAX_FAILED_LOGINS) return null;
  user.failed_login_count = 0;
  user.locked_until = clock.now() + LOCK_DURATION_MS;
  db.mfaTokens = db.mfaTokens.filter((t) => t.user_id !== user.id);
  return lockedResponse(user);
}

function completeLogin(user: MockUser): Response {
  user.failed_login_count = 0;
  user.locked_until = null;
  const access_token = newToken();
  db.accessTokens.push({ token: access_token, user_id: user.id, expires_at: clock.now() + ACCESS_TOKEN_TTL_MS });
  const tokens: TokenResponse = { access_token, token_type: "bearer", expires_in: ACCESS_TOKEN_TTL_MS / 1000 };
  return json(200, { status: "ok", user: toUser(user), ...tokens } satisfies LoginResponse);
}

function authenticate(headers: Headers, role?: Role): MockUser | Response {
  const header = headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const row = db.accessTokens.find((t) => t.token === token);
  const user = row && db.users.find((u) => u.id === row.user_id);
  if (!row || row.expires_at <= clock.now() || !user || user.status !== "active") {
    return apiError(401, "UNAUTHORIZED", "Please sign in.");
  }
  if (role && user.role !== role) {
    return apiError(403, "FORBIDDEN", "You do not have permission to do this.");
  }
  return user;
}

function readBody(init?: RequestInit): Record<string, unknown> {
  try {
    const parsed = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function route(
  method: string,
  path: string,
  headers: Headers,
  body: Record<string, unknown>,
  query: URLSearchParams = new URLSearchParams(),
): Response {
  const admin = adminRoute(method, path, headers, body, query);
  if (admin) return admin;

  // PREVIEW: zones and AI settings answered with demo data (as the web mock).
  if (isPreviewPath(path)) {
    const user = authenticate(headers);
    if (user instanceof Response) return user;
    const cameras: PreviewCamera[] = db.cameras.map((c) => ({
      id: c.id,
      owner_id: c.owner_id,
      name: c.name,
      ai_features: { ...c.ai_features },
      privacy_mode: c.privacy_mode,
      health: c.health,
      health_changed_at: c.health_changed_at,
      updated_at: c.updated_at,
    }));
    return previewRoute(method, path, body, query, {
      user: { id: user.id, role: user.role },
      cameras,
      now: clock.now(),
      reseedOnChange: false,
    }) ?? notFound();
  }

  // UP-07: always the same answer, so it never reveals whether an account exists
  // (as web/src/mocks/handlers/password.ts and the backend). The link itself only goes by email.
  if (method === "POST" && path === "/auth/password/forgot") {
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!z.email().safeParse(email).success) return validationError({ email: "Enter a valid email address." });
    const user = db.users.find((u) => u.email === email);
    if (user && user.status !== "deactivated") {
      db.passwordLinks.push({ user_id: user.id, kind: user.status === "invited" ? "set" : "reset", at: clock.now() });
    }
    return new Response(null, { status: 202 });
  }

  if (method === "POST" && path === "/auth/login") {
    const fields: Record<string, string> = {};
    if (typeof body.email !== "string" || !body.email.trim()) fields.email = "Email is required.";
    if (typeof body.password !== "string" || !body.password) fields.password = "Password is required.";
    if (Object.keys(fields).length) {
      return apiError(422, "VALIDATION_ERROR", "Some fields are invalid.", { fields });
    }
    const email = (body.email as string).trim().toLowerCase();
    const user = db.users.find((u) => u.email === email);
    if (!user) return invalidCredentials();
    const locked = checkLocked(user);
    if (locked) return locked;
    if (user.password !== body.password) return recordFailure(user) ?? invalidCredentials();
    if (user.status === "deactivated") {
      return apiError(403, "ACCOUNT_DEACTIVATED", "This account has been deactivated. Please contact the administrator.");
    }
    if (user.totp_enabled) {
      // The failure count resets only once the 2FA code is also correct.
      const mfa_token = newToken();
      db.mfaTokens.push({ token: mfa_token, user_id: user.id, expires_at: clock.now() + MFA_TOKEN_TTL_MS });
      return json(200, { status: "totp_required", mfa_token } satisfies LoginResponse);
    }
    return completeLogin(user);
  }

  if (method === "POST" && path === "/auth/login/totp") {
    const pending = db.mfaTokens.find((t) => t.token === body.mfa_token);
    if (!pending || pending.expires_at <= clock.now()) return mfaExpired();
    const user = db.users.find((u) => u.id === pending.user_id);
    if (!user || user.status !== "active" || !user.totp_secret) return mfaExpired();
    const locked = checkLocked(user);
    if (locked) return locked;
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!verifyTotp(user.totp_secret, code, clock.now())) {
      return recordFailure(user) ?? apiError(401, "INVALID_TOTP_CODE", "The code is not correct.");
    }
    db.mfaTokens = db.mfaTokens.filter((t) => t !== pending);
    return completeLogin(user);
  }

  if (method === "POST" && path === "/auth/logout") {
    const header = headers.get("Authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    db.accessTokens = db.accessTokens.filter((t) => t.token !== token);
    return new Response(null, { status: 204 });
  }

  if (method === "GET" && path === "/me") {
    const user = authenticate(headers);
    if (user instanceof Response) return user;
    return json(200, meResponse(user));
  }

  // UP-05: the signed-in user edits their full name and phone (as web/src/mocks/handlers/me.ts).
  if (method === "PATCH" && path === "/me") {
    const user = authenticate(headers);
    if (user instanceof Response) return user;
    if ("email" in body) {
      return validationError({ email: "Only an Administrator can change your email address." });
    }
    const parsed = profileSchema(user.role === "Homeowner").partial().safeParse(body);
    if (!parsed.success) return validationError(zodFields(parsed.error.issues));
    Object.assign(user, parsed.data);
    return json(200, meResponse(user));
  }

  // UP-10: turn 2FA on (setup, then confirm with a code) or off (password and code),
  // with the same rules and messages as web/src/mocks/handlers/me.ts and the backend.
  if (method === "POST" && path === "/me/totp/setup") {
    const user = authenticate(headers);
    if (user instanceof Response) return user;
    if (user.totp_enabled) return apiError(409, "CONFLICT", "Two-factor authentication is already on.");
    user.totp_pending_secret = generateTotpSecret();
    return json(200, {
      secret: user.totp_pending_secret,
      otpauth_uri: otpauthUri(user.totp_pending_secret, user.email),
    } satisfies TotpSetupResponse);
  }
  if (method === "POST" && path === "/me/totp/enable") {
    const user = authenticate(headers);
    if (user instanceof Response) return user;
    if (user.totp_enabled) return apiError(409, "CONFLICT", "Two-factor authentication is already on.");
    if (!user.totp_pending_secret) return apiError(409, "CONFLICT", "Start the setup again to get a new QR code.");
    if (!verifyTotp(user.totp_pending_secret, String(body.code ?? "").trim(), clock.now())) {
      return apiError(400, "INVALID_TOTP_CODE", "The code is not correct.", {
        fields: { code: "The code is not correct. Check the time on your phone and try again." },
      });
    }
    user.totp_secret = user.totp_pending_secret;
    user.totp_pending_secret = null;
    user.totp_enabled = true;
    return json(200, meResponse(user));
  }
  if (method === "POST" && path === "/me/totp/disable") {
    const user = authenticate(headers);
    if (user instanceof Response) return user;
    if (!user.totp_enabled || !user.totp_secret) {
      return apiError(409, "CONFLICT", "Two-factor authentication is already off.");
    }
    const fields: Record<string, string> = {};
    if (body.password !== user.password) fields.password = "Your password is not correct.";
    if (!verifyTotp(user.totp_secret, String(body.code ?? "").trim(), clock.now())) {
      fields.code = "The code is not correct.";
    }
    if (Object.keys(fields).length) {
      return apiError(400, "VALIDATION_ERROR", "Check your password and code.", { fields });
    }
    user.totp_enabled = false;
    user.totp_secret = null;
    return json(200, meResponse(user));
  }

  // LM-06: the live layout follows the user across devices.
  if (method === "PATCH" && path === "/me/preferences") {
    const user = authenticate(headers);
    if (user instanceof Response) return user;
    if (body.live_layout !== "1x1" && body.live_layout !== "2x2") {
      return validationError({ live_layout: "Choose 1x1 or 2x2." });
    }
    user.live_layout = body.live_layout;
    return json(200, meResponse(user));
  }

  // Stand-in for MediaMTX (as backend test_pattern_gateway): checks the stream token, then
  // reports the feed state. The app draws a test pattern; there is no real video yet.
  const gatewayRoute = path.match(/^\/gateway\/test-pattern\/([^/]+)\/session$/);
  if (method === "GET" && gatewayRoute) {
    const cameraId = decodeURIComponent(gatewayRoute[1]);
    const token = bearer(headers);
    const grant = db.streamTokens.find((t) => t.token === token);
    const denied = () => apiError(401, "STREAM_TOKEN_INVALID", "This live-view link is not valid or has expired.");
    // LM-04: a token opens only the one camera it was issued for, and only for 5 minutes.
    if (!grant || grant.camera_id !== cameraId || grant.expires_at <= clock.now()) return denied();
    const cam = db.cameras.find((c) => c.id === cameraId);
    const viewer = db.users.find((u) => u.id === grant.user_id);
    if (!cam || !viewer || viewer.status !== "active" || cam.owner_id !== viewer.id) return denied();
    if (cam.privacy_mode) {
      return apiError(403, "PRIVACY_MODE", "Privacy mode is on for this camera, so live view is off.");
    }
    if (cam.gateway_down) return apiError(503, "STREAM_INTERRUPTED", "The stream was interrupted.");
    const state = cam.health === "ok" ? "live" : cam.health === "no_response" ? "offline" : "error";
    return json(200, { state });
  }

  // UP-05: change password. A wrong current password does not count toward the lockout.
  if (method === "POST" && path === "/me/password") {
    const user = authenticate(headers);
    if (user instanceof Response) return user;
    if (typeof body.current_password !== "string" || body.current_password !== user.password) {
      return apiError(400, "INVALID_CURRENT_PASSWORD", "Your current password is not correct.", {
        fields: { current_password: "Your current password is not correct." },
      });
    }
    const problem = passwordProblem(body.new_password);
    if (problem) return validationError({ new_password: problem });
    if (body.new_password === body.current_password) {
      return validationError({ new_password: "Choose a password different from your current one." });
    }
    user.password = body.new_password as string;
    // Stay signed in here; every other device must sign in again.
    const keep = bearer(headers);
    db.accessTokens = db.accessTokens.filter((t) => t.user_id !== user.id || t.token === keep);
    return new Response(null, { status: 204 });
  }

  // UP-04: a Homeowner only ever sees their own properties; others are "not found". No delete.
  if (path === "/properties" && (method === "GET" || method === "POST")) {
    const owner = authenticate(headers, "Homeowner");
    if (owner instanceof Response) return owner;
    if (method === "GET") {
      const items = db.properties
        .filter((p) => p.owner_id === owner.id)
        .sort((a, b) => a.created_at - b.created_at || a.name.localeCompare(b.name))
        .map(toProperty);
      return json(200, { items } satisfies { items: Property[] });
    }
    const parsed = propertySchema.safeParse(body);
    if (!parsed.success) return validationError(zodFields(parsed.error.issues));
    const now = clock.now();
    const created: MockProperty = { id: `prp_new_${nextId++}`, owner_id: owner.id, ...parsed.data, created_at: now, updated_at: now };
    db.properties.push(created);
    return json(201, toProperty(created));
  }
  const propertyRoute = path.match(/^\/properties\/([^/]+)$/);
  if (propertyRoute && (method === "GET" || method === "PATCH")) {
    const owner = authenticate(headers, "Homeowner");
    if (owner instanceof Response) return owner;
    const id = decodeURIComponent(propertyRoute[1]);
    const prop = db.properties.find((p) => p.id === id && p.owner_id === owner.id);
    if (!prop) return notFound();
    if (method === "GET") return json(200, toProperty(prop));
    const parsed = propertySchema.partial().safeParse(body);
    if (!parsed.success) return validationError(zodFields(parsed.error.issues));
    Object.assign(prop, parsed.data, { updated_at: clock.now() });
    return json(200, toProperty(prop));
  }

  if (method === "GET" && path === "/cameras") {
    const owner = authenticate(headers, "Homeowner");
    if (owner instanceof Response) return owner;
    const propertyId = query.get("property_id");
    const items = db.cameras
      .filter((c) => c.owner_id === owner.id)
      .filter((c) => !propertyId || c.property_id === propertyId)
      .sort((a, b) => a.created_at - b.created_at || a.name.localeCompare(b.name))
      .map(toCamera);
    return json(200, { items } satisfies { items: Camera[] });
  }

  // CM-01 / CM-08: add a camera at one of the Homeowner's own properties.
  if (method === "POST" && path === "/cameras") {
    const owner = authenticate(headers, "Homeowner");
    if (owner instanceof Response) return owner;
    const parsed = newCameraSchema.safeParse(body);
    if (!parsed.success) return validationError(zodFields(parsed.error.issues));
    const ownProperty = db.properties.some((p) => p.id === parsed.data.property_id && p.owner_id === owner.id);
    if (!ownProperty) return validationError(choosePropertyError);
    const duplicate = duplicateStream(parsed.data.property_id, parsed.data.rtsp_url);
    if (duplicate) return duplicate;
    const now = clock.now();
    const created: MockCamera = {
      id: `cam_new_${nextId++}`,
      owner_id: owner.id,
      ...parsed.data,
      location_label: parsed.data.location_label || null,
      privacy_mode: false,
      ai_features: { ...DEFAULT_AI_FEATURES },
      health: probeCamera(parsed.data),
      health_changed_at: now,
      gateway_down: false,
      last_test: null,
      connection_change: null,
      created_at: now,
      updated_at: now,
    };
    db.cameras.push(created);
    return json(201, toCamera(created));
  }

  // CM-02 to CM-09: one of the Homeowner's own cameras. Another owner's camera is "not found".
  const cameraRoute = path.match(
    /^\/cameras\/([^/]+)(\/privacy|\/ai-features|\/stream-session|\/test|\/connection-change)?$/,
  );
  if (cameraRoute) {
    const owner = authenticate(headers, "Homeowner");
    if (owner instanceof Response) return owner;
    const id = decodeURIComponent(cameraRoute[1]);
    const cam = db.cameras.find((c) => c.id === id && c.owner_id === owner.id);
    const action = cameraRoute[2] ?? "";

    if (method === "GET" && action === "") return cam ? json(200, toCamera(cam)) : notFound();

    // CM-02 / CM-07: name, location and property. Moving must not create a duplicate.
    if (method === "PATCH" && action === "") {
      if (!cam) return notFound();
      const parsed = updateCameraSchema.safeParse(body);
      if (!parsed.success) return validationError(zodFields(parsed.error.issues));
      const { name, location_label, property_id } = parsed.data;
      if (property_id !== undefined && !db.properties.some((p) => p.id === property_id && p.owner_id === owner.id)) {
        return validationError(choosePropertyError);
      }
      const duplicate = duplicateStream(property_id ?? cam.property_id, cam.rtsp_url, cam.id);
      if (duplicate) return duplicate;
      if (name !== undefined) cam.name = name;
      if (location_label !== undefined) cam.location_label = location_label || null;
      if (property_id !== undefined) cam.property_id = property_id;
      cam.updated_at = clock.now();
      return json(200, toCamera(cam));
    }

    // CM-02: remove the camera together with its stored connection details.
    if (method === "DELETE" && action === "") {
      if (!cam) return notFound();
      db.cameras = db.cameras.filter((c) => c !== cam);
      db.streamTokens = db.streamTokens.filter((t) => t.camera_id !== cam.id);
      return new Response(null, { status: 204 });
    }

    // CM-03: the on-premises machine tests the camera as it is now and reports back.
    if (method === "POST" && action === "/test") {
      if (!cam) return notFound();
      if (cam.last_test && clock.now() < cam.last_test.completes_at) {
        return apiError(409, "CONFLICT", "A connection test is already running for this camera.");
      }
      const now = clock.now();
      const health = probeCamera(cam);
      setHealth(cam, health);
      cam.last_test = {
        requested_at: now,
        completes_at: now + SIMULATED_TEST_MS,
        outcome: health === "ok" ? "success" : "failed",
        message: testMessages[health],
      };
      return json(202, toCamera(cam));
    }

    // CM-06: new connection details, used only if the on-premises machine's test passes.
    if (method === "POST" && action === "/connection-change") {
      if (!cam) return notFound();
      settleConnectionChange(cam);
      if (cam.connection_change && !cam.connection_change.settled) {
        return apiError(409, "CONFLICT", "New connection details are already being tested.");
      }
      const parsed = cameraCredentialsSchema.strict().safeParse(body);
      if (!parsed.success) return validationError(zodFields(parsed.error.issues));
      const duplicate = duplicateStream(cam.property_id, parsed.data.rtsp_url, cam.id);
      if (duplicate) return duplicate;
      const now = clock.now();
      const health = probeCamera(parsed.data);
      cam.connection_change = {
        candidate: parsed.data,
        requested_at: now,
        completes_at: now + SIMULATED_TEST_MS,
        outcome: health === "ok" ? "success" : "failed",
        message: testMessages[health],
        settled: false,
      };
      return json(202, toCamera(cam));
    }

    if (method === "POST" && action === "/privacy") {
      if (!cam) return notFound();
      if (typeof body.enabled !== "boolean") return validationError({ enabled: "Send true or false." });
      if (cam.privacy_mode !== body.enabled) {
        cam.privacy_mode = body.enabled;
        cam.updated_at = clock.now();
        const property = db.properties.find((p) => p.id === cam.property_id);
        addAudit(owner, body.enabled ? "camera.privacy_on" : "camera.privacy_off", {
          type: "camera",
          id: cam.id,
          label: `${cam.name} (${property?.name ?? "property"})`,
        });
      }
      return json(200, toCamera(cam));
    }

    // LM-01 / LM-04: a 5-minute token for this one camera. Never the RTSP URL or credentials.
    if (method === "POST" && action === "/stream-session") {
      if (!cam) return notFound();
      if (cam.privacy_mode) {
        return apiError(409, "PRIVACY_MODE", "Privacy mode is on for this camera, so live view is off.");
      }
      db.streamTokens = db.streamTokens.filter((t) => t.expires_at > clock.now());
      const token = newToken();
      const expires_at = clock.now() + STREAM_TOKEN_TTL_MS;
      db.streamTokens.push({ token, camera_id: cam.id, user_id: owner.id, expires_at });
      return json(200, {
        token,
        expires_in: STREAM_TOKEN_TTL_MS / 1000,
        expires_at: new Date(expires_at).toISOString(),
        gateway_url: gatewayPath(cam.id),
        protocol: "mock",
      } satisfies StreamSession);
    }

    if (method === "PUT" && action === "/ai-features") {
      if (!cam) return notFound();
      const parsed = aiFeaturesSchema.safeParse(body);
      if (!parsed.success) return validationError(zodFields(parsed.error.issues));
      cam.ai_features = parsed.data;
      cam.updated_at = clock.now();
      return json(200, toCamera(cam));
    }
  }

  return apiError(404, "NOT_FOUND", "Not found.");
}

/** A `fetch` replacement that answers /api/v1 calls from the mock data. */
export async function mockFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const href = typeof input === "string" ? input : "href" in input ? input.href : input.url;
  // Path and query, without host (no URL parsing: older React Native URL lacks pathname).
  const path = (href.match(/^[a-z]+:\/\/[^/]+(\/[^?#]*)?/i)?.[1] ?? "/").replace(/^\/api\/v1/, "");
  const query = new URLSearchParams(href.match(/\?([^#]*)/)?.[1] ?? "");
  const method = (init?.method ?? "GET").toUpperCase();
  return route(method, path, new Headers(init?.headers), readBody(init), query);
}
