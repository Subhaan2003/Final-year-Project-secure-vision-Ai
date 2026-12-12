import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiUrl } from "@/lib/config";
import { sceneHint } from "@/lib/preview-scene";
import { getDb } from "@/mocks/db";
import { ApiError } from "./errors";
import type { Camera, MeResponse, User } from "./types";

const real = vi.hoisted(() => ({
  me: null as unknown,
  cameras: [] as unknown[],
  meCalls: 0,
}));

vi.mock("./endpoints/auth", () => ({
  getMe: async () => {
    real.meCalls += 1;
    if (real.me instanceof Error) throw real.me;
    return real.me;
  },
}));
vi.mock("./endpoints/cameras", () => ({
  camerasApi: { list: async () => real.cameras },
}));

const { previewFetch, resetPreviewSync } = await import("./preview-live");

function user(role: User["role"], fullName: string): MeResponse {
  return {
    user: { id: "11111111-1111-1111-1111-111111111111", role, full_name: fullName, email: "x@example.com" } as User,
    preferences: {} as MeResponse["preferences"],
    session_idle_timeout_minutes: 30,
  };
}

function camera(id: string, name: string, extra: Partial<Camera> = {}): Camera {
  return {
    id,
    property_id: "aaaaaaaa-0000-0000-0000-000000000001",
    property_name: "Real Home",
    name,
    location_label: null,
    has_credentials: true,
    status: "online",
    last_seen_at: "2026-12-01T10:00:00Z",
    error_reason: null,
    last_test: null,
    ai_features: { person_tracking: true, unauthorized_entry: true, suspicious_activity: true, fire_smoke: true },
    privacy_mode: false,
    ai_active: true,
    connection_change: null,
    created_at: "2026-11-01T10:00:00Z",
    updated_at: "2026-11-01T10:00:00Z",
    ...extra,
  };
}

const GATE = "c0000000-0000-0000-0000-000000000001";
const YARD = "c0000000-0000-0000-0000-000000000002";

async function get(path: string) {
  const res = await previewFetch(apiUrl(path), { headers: { Authorization: "Bearer preview" } });
  return { status: res.status, body: await res.json() };
}

let networkFetch: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetPreviewSync();
  real.meCalls = 0;
  real.me = user("Homeowner", "Real Homeowner");
  real.cameras = [camera(GATE, "Main Entrance Cam"), camera(YARD, "Garden Cam", { status: "offline", error_reason: "no_response" })];
  networkFetch = vi.spyOn(globalThis, "fetch");
});
afterEach(() => networkFetch.mockRestore());

describe("preview pages in live mode (answered in the browser)", () => {
  it("shows the Homeowner's real cameras and never sends a request over the network", async () => {
    const events = await get("/events?page_size=100");
    expect(events.status).toBe(200);
    expect(events.body.total).toBeGreaterThan(0);
    const names = new Set(events.body.items.map((e: { camera_name: string }) => e.camera_name));
    expect([...names].sort()).toEqual(["Garden Cam", "Main Entrance Cam"]);
    expect(events.body.items.every((e: { property_name: string }) => e.property_name === "Real Home")).toBe(true);

    // Starter zones follow the scene picked from the camera name.
    const zones = await get(`/zones?camera_id=${GATE}`);
    expect(zones.body.items.map((z: { name: string }) => z.name)).toContain("Gate approach");
    expect(sceneHint(GATE)).toBe("gate");
    expect(sceneHint(YARD)).toBe("lawn");

    // Pipeline state follows the real camera status.
    const ai = await get(`/cameras/${YARD}/ai-settings`);
    expect(ai.body.pipeline.status).not.toBe("running");

    // The Ayesha demo cameras are gone; the demo user shows the real name.
    expect(getDb().cameras.some((c) => c.id === "cam_front_gate")).toBe(false);
    expect(getDb().users.find((u) => u.id === "usr_ayesha")?.full_name).toBe("Real Homeowner");

    expect(networkFetch).not.toHaveBeenCalled();
    // /me and /cameras are read once and reused for the burst of requests.
    expect(real.meCalls).toBe(1);
  });

  it("answers unknown preview paths with 404 instead of calling the backend", async () => {
    const res = await get("/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(networkFetch).not.toHaveBeenCalled();
  });

  it("regenerates the demo data when a real camera is renamed", async () => {
    await get("/events");
    real.cameras = [camera(GATE, "Front Door"), camera(YARD, "Garden Cam")];
    resetPreviewSync();
    const events = await get("/events?page_size=100");
    const names = new Set(events.body.items.map((e: { camera_name: string }) => e.camera_name));
    expect(names.has("Front Door")).toBe(true);
    expect(names.has("Main Entrance Cam")).toBe(false);
  });

  it("runs an Administrator as the demo Administrator (system health yes, Homeowner pages no)", async () => {
    real.me = user("Administrator", "Real Admin");
    expect((await get("/admin/system-health")).status).toBe(200);
    expect((await get("/events")).status).toBe(403);
    expect(networkFetch).not.toHaveBeenCalled();
  });

  it("passes on the backend's answer when the session has ended", async () => {
    real.me = new ApiError(401, "UNAUTHORIZED", "Your session has expired. Please sign in again.");
    const res = await get("/events");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });
});
