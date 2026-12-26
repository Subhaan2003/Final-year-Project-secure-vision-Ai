/**
 * Mock API for EXPO_PUBLIC_API_MODE=mock. It answers inside the app, with the same
 * demo accounts and rules as the web mock (web/src/mocks): 5 wrong passwords or 2FA
 * codes lock an account for 15 minutes, 2FA sign-in steps expire after 5 minutes and
 * access tokens after 15 minutes. Data is in memory and resets when the app reloads.
 *
 * MOCK ONLY: passwords are plain text here. The real backend never stores them.
 */
import type {
  Camera,
  LoginResponse,
  MeResponse,
  Property,
  Role,
  StreamSession,
  TokenResponse,
  User,
} from "@/lib/api/types";
import { passwordProblem, profileSchema } from "@/lib/validation/account";
import { aiFeaturesSchema } from "@/lib/validation/ai";
import { propertySchema } from "@/lib/validation/property";
import { verifyTotp } from "./totp";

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
 * A mock camera. The mobile mock never holds an RTSP URL or credentials: the phone
 * cannot add cameras, and the API never returns them.
 */
interface MockCamera {
  id: string;
  owner_id: string;
  property_id: string;
  name: string;
  location_label: string | null;
  privacy_mode: boolean;
  ai_features: Camera["ai_features"];
  health: CameraHealth;
  health_changed_at: number;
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
  ): MockCamera => ({
    id,
    owner_id: "usr_ayesha",
    property_id,
    name,
    location_label,
    privacy_mode: false,
    ai_features,
    health: "ok",
    health_changed_at: t,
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
      }),
      camera("cam_backyard", "prp_ayesha_home", "Backyard", "Lawn", {
        person_tracking: true,
        unauthorized_entry: false,
        suspicious_activity: false,
        fire_smoke: true,
      }),
    ],
    accessTokens: [],
    mfaTokens: [],
    streamTokens: [],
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

/** Public view of a camera, worked out like web/src/mocks/handlers/cameras.ts toCamera(). */
function toCamera(c: MockCamera): Camera {
  const property = db.properties.find((p) => p.id === c.property_id);
  return {
    id: c.id,
    property_id: c.property_id,
    property_name: property?.name ?? "",
    name: c.name,
    location_label: c.location_label,
    has_credentials: true,
    status: c.health === "ok" ? "online" : c.health === "no_response" ? "offline" : "error",
    // While streaming the camera is seen continuously; otherwise when it stopped.
    last_seen_at: new Date(c.health === "ok" ? clock.now() : c.health_changed_at).toISOString(),
    error_reason: c.health === "no_response" ? "no_response" : c.health === "auth_failed" ? "wrong_password" : null,
    last_test: null,
    ai_features: { ...c.ai_features },
    privacy_mode: c.privacy_mode,
    ai_active: !c.privacy_mode && c.health === "ok" && Object.values(c.ai_features).some(Boolean),
    connection_change: null,
    created_at: new Date(c.created_at).toISOString(),
    updated_at: new Date(c.updated_at).toISOString(),
  };
}

/** Puts the demo data back (used by tests). */
export function resetMockDb(): void {
  db = seed();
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
  return { user: toUser(user), preferences: { live_layout: user.live_layout }, session_idle_timeout_minutes: 30 };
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

  // CM-04 / CM-05 / CM-09: one of the Homeowner's own cameras. Another owner's camera is "not found".
  const cameraRoute = path.match(/^\/cameras\/([^/]+)(\/privacy|\/ai-features|\/stream-session)?$/);
  if (cameraRoute) {
    const owner = authenticate(headers, "Homeowner");
    if (owner instanceof Response) return owner;
    const id = decodeURIComponent(cameraRoute[1]);
    const cam = db.cameras.find((c) => c.id === id && c.owner_id === owner.id);
    const action = cameraRoute[2] ?? "";

    if (method === "GET" && action === "") return cam ? json(200, toCamera(cam)) : notFound();

    if (method === "POST" && action === "/privacy") {
      if (!cam) return notFound();
      if (typeof body.enabled !== "boolean") return validationError({ enabled: "Send true or false." });
      if (cam.privacy_mode !== body.enabled) {
        cam.privacy_mode = body.enabled;
        cam.updated_at = clock.now();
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
