import { createApiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import type { LoginResponse, MeResponse } from "@/lib/api/types";
import { clock, mockFetch, resetMockDb, SEED_PASSWORDS, SEED_TOTP_SECRET } from "@/mocks/server";
import { totpAt } from "@/mocks/totp";

let now = 1_800_000_000_000;
let token: string | null = null;
const client = createApiClient({
  baseUrl: "https://mock.test/api/v1",
  getAccessToken: () => token,
  fetchImpl: mockFetch,
});

const login = (email: string, password: string) =>
  client.post<LoginResponse>("/auth/login", { email, password }, { auth: false });

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
  }
  throw new Error("expected an ApiError");
}

beforeEach(() => {
  now = 1_800_000_000_000;
  clock.now = () => now;
  token = null;
  resetMockDb();
});

it("signs in a Homeowner and returns a 15-minute token", async () => {
  const res = await login("  AYESHA@example.com ", SEED_PASSWORDS.homeowner);
  expect(res.status).toBe("ok");
  if (res.status !== "ok") return;
  expect(res.user.role).toBe("Homeowner");
  expect(res.expires_in).toBe(900);
  token = res.access_token;
  const me = await client.get<MeResponse>("/me");
  expect(me.user.email).toBe("ayesha@example.com");
});

it("gives the same error for a wrong password and an unknown email", async () => {
  const wrong = await failure(login("ayesha@example.com", "Wrong1234"));
  const unknown = await failure(login("nobody@example.com", "Wrong1234"));
  expect([wrong.code, unknown.code]).toEqual(["INVALID_CREDENTIALS", "INVALID_CREDENTIALS"]);
});

it("asks for both fields", async () => {
  const error = await failure(login("", ""));
  expect(error.code).toBe("VALIDATION_ERROR");
  expect(error.details?.fields).toEqual({ email: "Email is required.", password: "Password is required." });
});

it("locks the account for 15 minutes after 5 wrong passwords", async () => {
  for (let i = 0; i < 4; i++) {
    expect((await failure(login("ayesha@example.com", "Wrong1234"))).code).toBe("INVALID_CREDENTIALS");
  }
  const locked = await failure(login("ayesha@example.com", "Wrong1234"));
  expect(locked.status).toBe(423);
  expect(locked.details?.locked_until).toBe(new Date(now + 15 * 60_000).toISOString());
  // Even the right password is refused while locked.
  expect((await failure(login("ayesha@example.com", SEED_PASSWORDS.homeowner))).code).toBe("ACCOUNT_LOCKED");
  now += 15 * 60_000 + 1;
  expect((await login("ayesha@example.com", SEED_PASSWORDS.homeowner)).status).toBe("ok");
});

it("refuses a deactivated account", async () => {
  const error = await failure(login("sara@example.com", SEED_PASSWORDS.homeowner));
  expect(error.code).toBe("ACCOUNT_DEACTIVATED");
});

it("asks for a 2FA code and accepts the right one", async () => {
  const first = await login("bilal@example.com", SEED_PASSWORDS.homeowner);
  expect(first.status).toBe("totp_required");
  if (first.status !== "totp_required") return;
  const wrong = await failure(
    client.post("/auth/login/totp", { mfa_token: first.mfa_token, code: "000000" }, { auth: false }),
  );
  expect(wrong.code).toBe("INVALID_TOTP_CODE");
  const ok = await client.post<{ access_token: string }>(
    "/auth/login/totp",
    { mfa_token: first.mfa_token, code: totpAt(SEED_TOTP_SECRET, now) },
    { auth: false },
  );
  expect(ok.access_token).toBeTruthy();
});

it("expires a 2FA step after 5 minutes", async () => {
  const first = await login("bilal@example.com", SEED_PASSWORDS.homeowner);
  if (first.status !== "totp_required") throw new Error("expected totp_required");
  now += 5 * 60_000;
  const error = await failure(
    client.post(
      "/auth/login/totp",
      { mfa_token: first.mfa_token, code: totpAt(SEED_TOTP_SECRET, now) },
      { auth: false },
    ),
  );
  expect(error.code).toBe("MFA_EXPIRED");
});

it("counts wrong 2FA codes toward the same lockout", async () => {
  const first = await login("bilal@example.com", SEED_PASSWORDS.homeowner);
  if (first.status !== "totp_required") throw new Error("expected totp_required");
  let last: ApiError | undefined;
  for (let i = 0; i < 5; i++) {
    last = await failure(
      client.post("/auth/login/totp", { mfa_token: first.mfa_token, code: "000000" }, { auth: false }),
    );
  }
  expect(last?.code).toBe("ACCOUNT_LOCKED");
});

it("ends the session on logout and after 15 minutes", async () => {
  const res = await login("ayesha@example.com", SEED_PASSWORDS.homeowner);
  if (res.status !== "ok") throw new Error("expected ok");
  token = res.access_token;
  await client.post("/auth/logout");
  expect((await failure(client.get("/me"))).code).toBe("UNAUTHORIZED");

  const again = await login("ayesha@example.com", SEED_PASSWORDS.homeowner);
  if (again.status !== "ok") throw new Error("expected ok");
  token = again.access_token;
  now += 15 * 60_000;
  expect((await failure(client.get("/me"))).code).toBe("UNAUTHORIZED");
});
