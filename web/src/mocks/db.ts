import type { AccountStatus, AuditEntry, Homeowner, Property, Role, User } from "@/lib/api/types";
import { clock } from "./clock";
import type { SceneKind } from "@/lib/preview-scene";
import type { PreviewData } from "./preview/store";

/**
 * In-memory "database" behind the mock API. It plays the role of the FastAPI
 * backend + PostgreSQL during frontend development and in tests.
 *
 * MOCK ONLY: passwords are kept in plain text here for simplicity. The real
 * backend stores Argon2 hashes and never returns them.
 */
export interface MockUser {
  id: string;
  role: Role;
  full_name: string;
  email: string;
  phone: string;
  status: AccountStatus;
  password: string | null;
  failed_login_count: number;
  locked_until: number | null;
  totp_enabled: boolean;
  totp_secret: string | null;
  /** Secret shown during 2FA setup, active only after a code confirms it. */
  totp_pending_secret: string | null;
  preferences: { live_layout: "1x1" | "2x2" };
  created_at: number;
}

export interface MockSession {
  token: string;
  user_id: string;
  expires_at: number;
}

export interface MockDb {
  users: MockUser[];
  accessTokens: MockSession[];
  refreshSessions: MockSession[];
  mfaTokens: MockSession[];
  passwordTokens: MockPasswordToken[];
  emails: MockEmail[];
  audit: AuditEntry[];
  properties: MockProperty[];
  cameras: MockCamera[];
  /** LM-01: short-lived live-view tokens (5 minutes). */
  streamTokens: { token: string; camera_id: string; user_id: string; expires_at: number }[];
  settings: MockSettings;
  /** UI prototype data (Sprints 3–6), created on first use; see mocks/preview/store.ts. */
  preview?: PreviewData;
  /** Live mode only: fingerprint of the real cameras the preview data was made from. */
  live_cameras?: string;
}

/**
 * MOCK ONLY: the real backend stores rtsp_url/username/password encrypted
 * (server-side key) and never returns them. Here they stay in memory so the
 * simulated on-premises agent can "test" them.
 */
export type CameraHealth = "ok" | "no_response" | "auth_failed";

export interface MockCamera {
  id: string;
  owner_id: string;
  property_id: string;
  name: string;
  location_label: string | null;
  ai_features: { person_tracking: boolean; unauthorized_entry: boolean; suspicious_activity: boolean; fire_smoke: boolean };
  privacy_mode: boolean;
  rtsp_url: string;
  username: string;
  password: string;
  /**
   * Simulated health as the on-premises machine would report it (CM-04):
   * ok = streaming, no_response = unreachable, auth_failed = rejected login.
   */
  health: CameraHealth;
  /** When the health last changed (start of the current state). */
  health_changed_at: number;
  /** Set from the mock tools page to simulate a failure; null = follow the demo rules. */
  sim_override: CameraHealth | null;
  /** Mock tools: the gateway drops this camera's stream until this time (LM-08). */
  interrupted_until: number | null;
  last_test: {
    requested_at: number;
    /** When the simulated on-premises machine reports back. */
    completes_at: number;
    outcome: "success" | "failed";
    message: string;
  } | null;
  /**
   * CM-06: new connection details waiting for the on-premises test. They are
   * applied only if the test passes; otherwise they are dropped.
   */
  connection_change: {
    candidate: { rtsp_url: string; username: string; password: string } | null;
    requested_at: number;
    completes_at: number;
    outcome: "success" | "failed";
    message: string;
    settled: boolean;
  } | null;
  /**
   * Preview only: which demo scene and starter zones a camera gets. Set for
   * the real cameras mirrored into the in-browser preview data in live mode.
   */
  scene?: SceneKind;
  created_at: number;
  updated_at: number;
}

export interface MockProperty {
  id: string;
  owner_id: string;
  name: string;
  address: string;
  city: string;
  created_at: number;
  updated_at: number;
}

/** Single-use link token for "reset password" and "set your password" emails. */
export interface MockPasswordToken {
  token: string;
  user_id: string;
  purpose: "reset" | "set";
  expires_at: number;
  used: boolean;
}

/** Captured outgoing email (the real provider is decided later). */
export interface MockEmail {
  id: string;
  to: string;
  subject: string;
  body: string;
  link: string;
  sent_at: number;
}

export interface MockSettings {
  retention_days: number;
  session_idle_timeout_minutes: number;
  alert_cooldown_minutes: number;
  updated_at: number;
  updated_by: string | null;
}

/** Seed accounts, documented in web/README.md (mock mode only). */
export const SEED_PASSWORDS = {
  admin: "Admin@12345",
  homeowner: "Homeowner@123",
} as const;

/** TOTP secret of the seeded 2FA user; add it to an authenticator app to sign in. */
export const SEED_TOTP_SECRET = "JBSWY3DPEHPK3PXP";

function seed(): MockDb {
  const t = clock.now();
  const base = {
    failed_login_count: 0,
    locked_until: null,
    totp_enabled: false,
    totp_secret: null,
    totp_pending_secret: null,
    preferences: { live_layout: "2x2" as const },
    created_at: t,
  };
  return {
    users: [
      {
        ...base,
        id: "usr_admin",
        role: "Administrator",
        full_name: "Platform Administrator",
        email: "admin@securevision.test",
        phone: "",
        status: "active",
        password: SEED_PASSWORDS.admin,
      },
      {
        ...base,
        id: "usr_ayesha",
        role: "Homeowner",
        full_name: "Ayesha Khan",
        email: "ayesha@example.com",
        phone: "+92 300 1234567",
        status: "active",
        password: SEED_PASSWORDS.homeowner,
      },
      {
        ...base,
        id: "usr_bilal",
        role: "Homeowner",
        full_name: "Bilal Ahmed",
        email: "bilal@example.com",
        phone: "+92 321 5550101",
        status: "active",
        password: SEED_PASSWORDS.homeowner,
        totp_enabled: true,
        totp_secret: SEED_TOTP_SECRET,
      },
      {
        ...base,
        id: "usr_sara",
        role: "Homeowner",
        full_name: "Sara Malik",
        email: "sara@example.com",
        phone: "+92 333 7654321",
        status: "deactivated",
        password: SEED_PASSWORDS.homeowner,
      },
    ],
    accessTokens: [],
    refreshSessions: [],
    mfaTokens: [],
    passwordTokens: [],
    emails: [],
    audit: [],
    properties: [
      {
        id: "prp_ayesha_home",
        owner_id: "usr_ayesha",
        name: "Home",
        address: "House 12, Street 4, DHA Phase 5",
        city: "Lahore",
        created_at: t,
        updated_at: t,
      },
      {
        id: "prp_ayesha_parents",
        owner_id: "usr_ayesha",
        name: "Parents' house",
        address: "45-B, Block C, Model Town",
        city: "Lahore",
        created_at: t,
        updated_at: t,
      },
      {
        id: "prp_bilal_home",
        owner_id: "usr_bilal",
        name: "Home",
        address: "House 7, Street 22, F-8/3",
        city: "Islamabad",
        created_at: t,
        updated_at: t,
      },
    ],
    cameras: [
      {
        id: "cam_front_gate",
        owner_id: "usr_ayesha",
        property_id: "prp_ayesha_home",
        name: "Front gate",
        location_label: "Gate",
        privacy_mode: false,
        ai_features: { person_tracking: true, unauthorized_entry: true, suspicious_activity: true, fire_smoke: true },
        rtsp_url: "rtsp://192.168.1.20:554/stream1",
        username: "viewer",
        password: "cam-pass-1",
        health: "ok",
        health_changed_at: t,
        sim_override: null,
        interrupted_until: null,
        last_test: null,
        connection_change: null,
        created_at: t,
        updated_at: t,
      },
      {
        id: "cam_backyard",
        owner_id: "usr_ayesha",
        property_id: "prp_ayesha_home",
        name: "Backyard",
        location_label: "Lawn",
        privacy_mode: false,
        ai_features: { person_tracking: true, unauthorized_entry: false, suspicious_activity: false, fire_smoke: true },
        rtsp_url: "rtsp://192.168.1.21:554/stream1",
        username: "viewer",
        password: "cam-pass-2",
        health: "ok",
        health_changed_at: t,
        sim_override: null,
        interrupted_until: null,
        last_test: null,
        connection_change: null,
        created_at: t,
        updated_at: t,
      },
    ],
    streamTokens: [],
    settings: {
      retention_days: 30,
      session_idle_timeout_minutes: 30,
      alert_cooldown_minutes: 5,
      updated_at: t,
      updated_by: null,
    },
  };
}

let db: MockDb = seed();
let persist: ((db: MockDb) => void) | null = null;

export function getDb(): MockDb {
  return db;
}

/** Restores the seed data (tests call this before each test). */
export function resetDb(): void {
  db = seed();
  saveDb();
}

/** Browser mock mode keeps data across page reloads via this hook. */
export function setPersistence(load: () => MockDb | null, save: (db: MockDb) => void): void {
  const stored = load();
  if (stored) db = stored;
  persist = save;
}

export function saveDb(): void {
  persist?.(db);
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

export function newToken(): string {
  return `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "");
}

export function findUserByEmail(email: string): MockUser | undefined {
  const needle = email.trim().toLowerCase();
  return db.users.find((u) => u.email.toLowerCase() === needle);
}

/** Public view of a user: never includes password or TOTP secret. */
export function toUser(u: MockUser): User {
  return {
    id: u.id,
    role: u.role,
    full_name: u.full_name,
    email: u.email,
    phone: u.phone,
    status: u.status,
    totp_enabled: u.totp_enabled,
    created_at: new Date(u.created_at).toISOString(),
  };
}

export function toHomeowner(u: MockUser): Homeowner {
  return {
    ...(toUser(u) as Homeowner),
    locked_until:
      u.locked_until !== null && u.locked_until > clock.now()
        ? new Date(u.locked_until).toISOString()
        : null,
  };
}

export function toProperty(p: MockProperty): Property {
  return {
    id: p.id,
    name: p.name,
    address: p.address,
    city: p.city,
    created_at: new Date(p.created_at).toISOString(),
    updated_at: new Date(p.updated_at).toISOString(),
  };
}
