import { session } from "@/lib/api";
import { listCameras, pickCamera } from "@/lib/api/cameras";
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
