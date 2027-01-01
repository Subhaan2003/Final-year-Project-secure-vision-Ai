import { session } from "@/lib/api";
import { setCameraAiFeatures } from "@/lib/api/cameras";
import { ApiError } from "@/lib/api/errors";
import { aiSettingsApi, zonesApi } from "@/lib/api/zones";
import type { LoginResponse } from "@/lib/api/types";
import { previewRoute } from "@/mocks/preview";
import { clock, mockFetch, resetMockDb, SEED_PASSWORDS, updateMockCamera } from "@/mocks/server";

async function signIn(email: string, password: string): Promise<void> {
  const res = await mockFetch("https://mock.test/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  const body = (await res.json()) as LoginResponse;
  if (body.status !== "ok") throw new Error("expected ok");
  session.setAccessToken(body.access_token);
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
  }
  throw new Error("expected an ApiError");
}

const area = [
  [0.1, 0.1],
  [0.3, 0.1],
  [0.3, 0.3],
] as [number, number][];

beforeEach(() => {
  clock.now = () => 1_800_000_000_000;
  resetMockDb();
  session.setAccessToken(null);
});

describe("zones (preview)", () => {
  it("lists the web's starter zones for the Homeowner's cameras, oldest first", async () => {
    await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
    const gate = await zonesApi.list("cam_front_gate");
    expect(gate.map((z) => [z.name, z.kind, z.direction])).toEqual([
      ["Gate approach", "restricted", null],
      ["Boundary wall", "line", "in"],
      ["Porch", "loitering", null],
      ["Street", "exclusion", null],
    ]);
    expect(gate[0]).toEqual({
      id: "zon_front_gate_1",
      camera_id: "cam_front_gate",
      name: "Gate approach",
      kind: "restricted",
      points: [[0.36, 0.52], [0.64, 0.52], [0.76, 0.95], [0.24, 0.95]],
      direction: null,
      created_at: expect.any(String),
      updated_at: expect.any(String),
    });
    expect((await zonesApi.list("cam_backyard")).map((z) => z.name)).toEqual(["Lawn", "Neighbour's tree"]);
    expect(await zonesApi.list()).toHaveLength(6);
  });

  it("adds, edits and deletes a zone", async () => {
    await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
    const zone = await zonesApi.create({ camera_id: "cam_backyard", name: "  Shed ", kind: "restricted", points: area, direction: null });
    expect(zone).toMatchObject({ camera_id: "cam_backyard", name: "Shed", kind: "restricted", points: area, direction: null });

    const line = await zonesApi.update(zone.id, { name: "Shed door", kind: "line", points: [[0, 0.5], [1, 0.5]], direction: "out" });
    expect(line).toMatchObject({ name: "Shed door", kind: "line", direction: "out", camera_id: "cam_backyard" });

    await zonesApi.remove(zone.id);
    expect((await zonesApi.list("cam_backyard")).map((z) => z.name)).toEqual(["Lawn", "Neighbour's tree"]);
    expect((await failure(zonesApi.remove(zone.id))).status).toBe(404);
  });

  it("checks the fields with the web's messages", async () => {
    await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
    const empty = await failure(zonesApi.create({ camera_id: "cam_front_gate", name: " ", kind: "restricted", points: [], direction: null }));
    expect(empty.status).toBe(422);
    expect(empty.details?.fields).toEqual({ name: "Enter a name.", points: "An area needs 3 to 20 points." });

    const line = await failure(
      zonesApi.create({ camera_id: "cam_front_gate", name: "Wall", kind: "line", points: area, direction: null }),
    );
    expect(line.details?.fields).toEqual({
      points: "A boundary line needs exactly 2 points.",
      direction: "Choose a direction.",
    });

    const outside = await failure(
      zonesApi.create({ camera_id: "cam_front_gate", name: "Out", kind: "restricted", points: [[0, 0], [1.2, 0], [0, 1]], direction: null }),
    );
    expect(outside.details?.fields).toEqual({ points: "Draw the shape inside the camera image." });

    const duplicate = await failure(
      zonesApi.create({ camera_id: "cam_front_gate", name: "porch", kind: "loitering", points: area, direction: null }),
    );
    expect(duplicate.details?.fields).toEqual({ name: "This camera already has a zone with this name." });

    const long = await failure(
      zonesApi.create({ camera_id: "cam_front_gate", name: "x".repeat(61), kind: "restricted", points: area, direction: null }),
    );
    expect(long.details?.fields).toEqual({ name: "Use 60 characters or fewer." });
  });

  it("keeps each Homeowner to their own cameras and zones", async () => {
    const ctx = {
      user: { id: "usr_bilal", role: "Homeowner" as const },
      cameras: [
        {
          id: "cam_front_gate",
          owner_id: "usr_ayesha",
          name: "Front gate",
          ai_features: { person_tracking: true, unauthorized_entry: true, suspicious_activity: true, fire_smoke: true },
          privacy_mode: false,
          health: "ok" as const,
          health_changed_at: 0,
          updated_at: 0,
        },
      ],
      now: 0,
      reseedOnChange: false,
    };
    const list = previewRoute("GET", "/zones", {}, new URLSearchParams(), ctx);
    expect(await list?.json()).toEqual({ items: [] });
    const create = previewRoute("POST", "/zones", { camera_id: "cam_front_gate", name: "Mine", kind: "restricted", points: area }, new URLSearchParams(), ctx);
    expect(create?.status).toBe(404);
    expect(previewRoute("GET", "/zones", {}, new URLSearchParams("camera_id=cam_front_gate"), ctx)?.status).toBe(404);
    expect(previewRoute("PUT", "/zones/zon_front_gate_1", {}, new URLSearchParams(), ctx)?.status).toBe(404);
    expect(previewRoute("GET", "/cameras/cam_front_gate/ai-settings", {}, new URLSearchParams(), ctx)?.status).toBe(404);

    await signIn("admin@securevision.test", SEED_PASSWORDS.admin);
    expect((await failure(zonesApi.list())).status).toBe(403);
    expect((await failure(aiSettingsApi.get("cam_front_gate"))).status).toBe(403);
  });

  it("refuses cameras that are not the Homeowner's", async () => {
    await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
    // As the backend: a camera that is not the Homeowner's is "not found".
    const other = await failure(
      zonesApi.create({ camera_id: "cam_unknown", name: "Gate", kind: "restricted", points: area, direction: null }),
    );
    expect(other.status).toBe(404);
    expect((await failure(zonesApi.list("cam_unknown"))).status).toBe(404);
    expect((await failure(zonesApi.update("zon_unknown", { name: "x", kind: "restricted", points: area, direction: null }))).status).toBe(404);
  });

  it("needs a signed-in user", async () => {
    expect((await failure(zonesApi.list())).status).toBe(401);
  });
});

describe("AI settings (preview)", () => {
  it("starts at medium with the face-obscured indicator off and the AI not set up", async () => {
    await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
    const s = await aiSettingsApi.get("cam_front_gate");
    expect(s).toEqual({
      camera_id: "cam_front_gate",
      sensitivity: "medium",
      face_obscured: false,
      pipeline: {
        status: "not_set_up",
        message: "No machine has reported AI for this camera, so no video is analysed yet.",
        since: null,
      },
    });
    // Nothing about the camera's stream or login is returned.
    expect(JSON.stringify(s)).not.toMatch(/rtsp|password|username/i);
  });

  it("saves sensitivity and the face-obscured indicator", async () => {
    await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
    const saved = await aiSettingsApi.update("cam_front_gate", { sensitivity: "high", face_obscured: true });
    expect(saved).toMatchObject({ sensitivity: "high", face_obscured: true });
    expect(await aiSettingsApi.get("cam_front_gate")).toMatchObject({ sensitivity: "high", face_obscured: true });
  });

  it("needs suspicious activity on for the face-obscured indicator", async () => {
    await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
    const error = await failure(aiSettingsApi.update("cam_backyard", { sensitivity: "low", face_obscured: true }));
    expect(error.details?.fields).toEqual({ face_obscured: "Turn on suspicious activity for this camera first." });
    const bad = await failure(aiSettingsApi.update("cam_backyard", { sensitivity: "max" as "low", face_obscured: false }));
    expect(bad.details?.fields).toEqual({ sensitivity: "Choose Low, Medium or High." });
  });

  it("reports why the pipeline is stopped, and never running until a machine reports it", async () => {
    await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
    // As the backend: a camera problem does not make up an AI status.
    updateMockCamera("cam_backyard", { health: "auth_failed" });
    expect((await aiSettingsApi.get("cam_backyard")).pipeline).toMatchObject({ status: "not_set_up", since: null });
    await setCameraAiFeatures("cam_front_gate", {
      person_tracking: false,
      unauthorized_entry: false,
      suspicious_activity: false,
      fire_smoke: false,
    });
    expect((await aiSettingsApi.get("cam_front_gate")).pipeline).toMatchObject({
      status: "stopped",
      message: "All AI features are off for this camera.",
      since: null,
    });
    updateMockCamera("cam_front_gate", { privacy_mode: true });
    expect((await aiSettingsApi.get("cam_front_gate")).pipeline.message).toBe("Privacy mode is on, so no video is analysed.");
    expect((await failure(aiSettingsApi.get("cam_unknown"))).status).toBe(404);
  });
});
