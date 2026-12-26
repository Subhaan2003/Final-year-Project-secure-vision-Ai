import { session } from "@/lib/api";
import { getMe, updatePreferences } from "@/lib/api/auth";
import { setCameraPrivacy } from "@/lib/api/cameras";
import { ApiError } from "@/lib/api/errors";
import { checkGateway, gatewayAddress, startStreamSession } from "@/lib/api/live";
import type { LoginResponse, StreamSession } from "@/lib/api/types";
import { clock, mockFetch, resetMockDb, SEED_PASSWORDS, SEED_TOTP_SECRET, updateMockCamera } from "@/mocks/server";
import { totpAt } from "@/mocks/totp";

let now = 1_800_000_000_000;

async function post(path: string, body: unknown): Promise<unknown> {
  const res = await mockFetch(`https://mock.test/api/v1${path}`, { method: "POST", body: JSON.stringify(body) });
  return res.json();
}

async function signInAs(email: string): Promise<void> {
  let body = (await post("/auth/login", { email, password: SEED_PASSWORDS.homeowner })) as
    | LoginResponse
    | { access_token: string };
  if ("status" in body && body.status === "totp_required") {
    body = (await post("/auth/login/totp", { mfa_token: body.mfa_token, code: totpAt(SEED_TOTP_SECRET, now) })) as {
      access_token: string;
    };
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

const check = (s: StreamSession) => checkGateway(s, mockFetch);

beforeEach(async () => {
  now = 1_800_000_000_000;
  clock.now = () => now;
  resetMockDb();
  await signInAs("ayesha@example.com");
});

describe("stream session (LM-01, LM-04)", () => {
  it("gives a 5-minute token and a gateway path, and nothing about the camera's address", async () => {
    const s = await startStreamSession("cam_front_gate");
    expect(s.expires_in).toBe(300);
    expect(Date.parse(s.expires_at) - now).toBe(5 * 60_000);
    expect(s.protocol).toBe("mock");
    expect(s.gateway_url).toBe("/api/v1/gateway/test-pattern/cam_front_gate");
    expect(JSON.stringify(s)).not.toMatch(/rtsp|192\.168\.|password|username/i);
  });

  it("reports the live feed state through the gateway", async () => {
    const s = await startStreamSession("cam_front_gate");
    expect(await check(s)).toEqual({ kind: "state", state: "live" });
    updateMockCamera("cam_front_gate", { health: "no_response" });
    expect(await check(s)).toEqual({ kind: "state", state: "offline" });
    updateMockCamera("cam_front_gate", { health: "auth_failed" });
    expect(await check(s)).toEqual({ kind: "state", state: "error" });
  });

  it("refuses the token after 5 minutes", async () => {
    const s = await startStreamSession("cam_front_gate");
    now += 5 * 60_000;
    expect(await check(s)).toEqual({ kind: "unauthorized" });
  });

  it("opens only the camera the token was issued for", async () => {
    const s = await startStreamSession("cam_front_gate");
    const forged = { ...s, gateway_url: "/api/v1/gateway/test-pattern/cam_backyard" };
    expect(await check(forged)).toEqual({ kind: "unauthorized" });
    expect(await check({ ...s, token: "made-up" })).toEqual({ kind: "unauthorized" });
  });

  it("does not give another Homeowner a token", async () => {
    await signInAs("bilal@example.com");
    expect((await failure(startStreamSession("cam_front_gate"))).status).toBe(404);
  });

  it("refuses live view in privacy mode, also for a token issued before", async () => {
    const s = await startStreamSession("cam_front_gate");
    await setCameraPrivacy("cam_front_gate", true);
    expect(await check(s)).toEqual({ kind: "privacy" });
    const error = await failure(startStreamSession("cam_front_gate"));
    expect(error.code).toBe("PRIVACY_MODE");
  });

  it("reports a lost connection when the gateway does not answer", async () => {
    const s = await startStreamSession("cam_front_gate");
    updateMockCamera("cam_front_gate", { gateway_down: true });
    expect(await check(s)).toEqual({ kind: "lost" });
    const offline = jest.fn(async () => {
      throw new TypeError("Network request failed");
    });
    expect(await checkGateway(s, offline as unknown as typeof fetch)).toEqual({ kind: "lost" });
  });

  it("sends the stream token to the gateway, never the user's access token", async () => {
    const s = await startStreamSession("cam_front_gate");
    const spy = jest.fn(mockFetch);
    await checkGateway(s, spy as unknown as typeof fetch);
    const headers = spy.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${s.token}`);
    expect(headers.Authorization).not.toContain(session.getAccessToken() ?? "none");
  });
});

describe("gateway address", () => {
  it("puts a gateway path on the API server and keeps full URLs", () => {
    expect(gatewayAddress("/api/v1/gateway/test-pattern/x", "http://192.168.1.5:8000/api/v1")).toBe(
      "http://192.168.1.5:8000/api/v1/gateway/test-pattern/x",
    );
    expect(gatewayAddress("https://media.example.com/cam/x", "http://localhost:8000/api/v1")).toBe(
      "https://media.example.com/cam/x",
    );
  });
});

describe("live layout preference (LM-06)", () => {
  it("saves the layout on the account", async () => {
    expect((await getMe()).preferences.live_layout).toBe("2x2");
    const res = await updatePreferences({ live_layout: "1x1" });
    expect(res.preferences.live_layout).toBe("1x1");
    expect((await getMe()).preferences.live_layout).toBe("1x1");
  });

  it("refuses other layouts", async () => {
    const error = await failure(updatePreferences({ live_layout: "3x3" as never }));
    expect(error.details).toMatchObject({ fields: { live_layout: "Choose 1x1 or 2x2." } });
  });
});
