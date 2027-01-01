import { session } from "@/lib/api";
import { getCamera, listCameras, pickCamera, setCameraAiFeatures, setCameraPrivacy } from "@/lib/api/cameras";
import { ApiError } from "@/lib/api/errors";
import type { Camera, LoginResponse } from "@/lib/api/types";
import { clock, mockFetch, resetMockDb, SEED_PASSWORDS, SEED_TOTP_SECRET, updateMockCamera } from "@/mocks/server";
import { totpAt } from "@/mocks/totp";

let now = 1_800_000_000_000;

async function post(path: string, body: unknown): Promise<unknown> {
  const res = await mockFetch(`https://mock.test/api/v1${path}`, { method: "POST", body: JSON.stringify(body) });
  return res.json();
}

async function signInAs(email: string, password: string): Promise<void> {
  let body = (await post("/auth/login", { email, password })) as LoginResponse | { access_token: string };
  if ("status" in body && body.status === "totp_required") {
    body = (await post("/auth/login/totp", {
      mfa_token: body.mfa_token,
      code: totpAt(SEED_TOTP_SECRET, now),
    })) as { access_token: string };
  }
  if (!("access_token" in body)) throw new Error("expected a token");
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

/** Any key that could carry a camera address or secret. (`has_credentials` is only a yes/no flag.) */
const SECRET_KEY = /^(rtsp.*|.*_?url|username|user|password|pass|credentials?|secret)$/i;

function allKeys(value: unknown, out: string[] = []): string[] {
  if (value && typeof value === "object") {
    for (const [key, inner] of Object.entries(value)) {
      out.push(key);
      allKeys(inner, out);
    }
  }
  return out;
}

beforeEach(() => {
  now = 1_800_000_000_000;
  clock.now = () => now;
  resetMockDb();
  session.setAccessToken(null);
});

it("lists only the signed-in Homeowner's cameras, with property names", async () => {
  await signInAs("ayesha@example.com", SEED_PASSWORDS.homeowner);
  const cameras = await listCameras();
  // Same order as the web: oldest first, then by name.
  expect(cameras.map((c) => c.name)).toEqual(["Backyard", "Front gate"]);
  expect(cameras[1]).toMatchObject({
    location_label: "Gate",
    property_name: "Home",
    status: "online",
    error_reason: null,
    privacy_mode: false,
    ai_active: true,
    last_seen_at: new Date(now).toISOString(),
  });
});

it("gives a Homeowner without cameras an empty list", async () => {
  await signInAs("bilal@example.com", SEED_PASSWORDS.homeowner);
  expect(await listCameras()).toEqual([]);
});

it("reports offline and wrong-password cameras with the time they stopped (CM-04, CM-10)", async () => {
  await signInAs("ayesha@example.com", SEED_PASSWORDS.homeowner);
  updateMockCamera("cam_front_gate", { health: "no_response" });
  updateMockCamera("cam_backyard", { health: "auth_failed" });
  const stoppedAt = now;
  now += 10 * 60_000;
  const [backyard, gate] = await listCameras();
  expect(gate).toMatchObject({ status: "offline", error_reason: "no_response", ai_active: false });
  expect(backyard).toMatchObject({ status: "error", error_reason: "wrong_password" });
  expect(gate.last_seen_at).toBe(new Date(stoppedAt).toISOString());
});

it("turns AI off for a camera in privacy mode (CM-09)", async () => {
  await signInAs("ayesha@example.com", SEED_PASSWORDS.homeowner);
  updateMockCamera("cam_backyard", { privacy_mode: true });
  const backyard = (await listCameras())[0];
  expect(backyard).toMatchObject({ privacy_mode: true, status: "online", ai_active: false });
});

it("refuses Administrators and signed-out requests", async () => {
  await signInAs("admin@securevision.test", SEED_PASSWORDS.admin);
  expect((await failure(listCameras())).status).toBe(403);
  session.setAccessToken(null);
  expect((await failure(listCameras())).status).toBe(401);
});

it("never returns an RTSP address or camera credentials", async () => {
  await signInAs("ayesha@example.com", SEED_PASSWORDS.homeowner);
  const res = await mockFetch("https://mock.test/api/v1/cameras", {
    headers: { Authorization: `Bearer ${session.getAccessToken()}` },
  });
  const text = await res.text();
  expect(text).not.toMatch(/rtsp:|password|username/i);
  expect(allKeys(JSON.parse(text)).filter((k) => SECRET_KEY.test(k))).toEqual([]);
});

it("drops any field outside the Camera contract, so secrets never reach the screen", async () => {
  await signInAs("ayesha@example.com", SEED_PASSWORDS.homeowner);
  const [camera] = await listCameras();
  const leaked = { ...camera, rtsp_url: "rtsp://10.0.0.5/live", username: "admin", password: "hunter2" };
  const picked = pickCamera(leaked as Camera);
  expect(picked).toEqual(camera);
  expect(JSON.stringify(picked)).not.toMatch(/rtsp:|hunter2/);
  expect(allKeys(picked).filter((k) => SECRET_KEY.test(k))).toEqual([]);
});

describe("one camera (CM-04, CM-05, CM-09)", () => {
  beforeEach(async () => {
    await signInAs("ayesha@example.com", SEED_PASSWORDS.homeowner);
  });

  it("returns one of the Homeowner's cameras", async () => {
    const camera = await getCamera("cam_front_gate");
    expect(camera).toMatchObject({ name: "Front gate", property_name: "Home", status: "online" });
  });

  it("does not show another Homeowner's camera", async () => {
    await signInAs("bilal@example.com", SEED_PASSWORDS.homeowner);
    expect((await failure(getCamera("cam_front_gate"))).status).toBe(404);
    expect((await failure(setCameraPrivacy("cam_front_gate", true))).status).toBe(404);
  });

  it("turns privacy mode on and off", async () => {
    const on = await setCameraPrivacy("cam_front_gate", true);
    expect(on).toMatchObject({ privacy_mode: true, ai_active: false });
    expect((await getCamera("cam_front_gate")).privacy_mode).toBe(true);
    const off = await setCameraPrivacy("cam_front_gate", false);
    expect(off).toMatchObject({ privacy_mode: false, ai_active: true });
  });

  it("saves the AI switches", async () => {
    const saved = await setCameraAiFeatures("cam_backyard", {
      person_tracking: false,
      unauthorized_entry: false,
      suspicious_activity: false,
      fire_smoke: true,
    });
    expect(saved.ai_features).toEqual({
      person_tracking: false,
      unauthorized_entry: false,
      suspicious_activity: false,
      fire_smoke: true,
    });
    expect(saved.ai_active).toBe(true);
  });

  it("refuses entry or suspicious activity without person tracking", async () => {
    const error = await failure(
      setCameraAiFeatures("cam_backyard", {
        person_tracking: false,
        unauthorized_entry: true,
        suspicious_activity: false,
        fire_smoke: true,
      }),
    );
    expect(error.status).toBe(422);
    expect(error.details).toMatchObject({
      fields: { unauthorized_entry: "Turn on person detection and tracking first." },
    });
  });

  it("turns AI processing off when every feature is off", async () => {
    const saved = await setCameraAiFeatures("cam_backyard", {
      person_tracking: false,
      unauthorized_entry: false,
      suspicious_activity: false,
      fire_smoke: false,
    });
    expect(saved.ai_active).toBe(false);
  });
});
