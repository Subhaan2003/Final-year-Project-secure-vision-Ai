import { session } from "@/lib/api";
import { getMe, totpApi } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/errors";
import type { LoginResponse } from "@/lib/api/types";
import { clock, mockFetch, resetMockDb, SEED_PASSWORDS, SEED_TOTP_SECRET } from "@/mocks/server";
import { base32Decode, base32Encode, totpAt } from "@/mocks/totp";

let now = 1_800_000_000_000;

async function login(email: string, code?: () => string): Promise<LoginResponse> {
  const res = await mockFetch("https://mock.test/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password: SEED_PASSWORDS.homeowner }),
  });
  let body = (await res.json()) as LoginResponse;
  if (body.status === "totp_required" && code) {
    const second = await mockFetch("https://mock.test/api/v1/auth/login/totp", {
      method: "POST",
      body: JSON.stringify({ mfa_token: body.mfa_token, code: code() }),
    });
    body = (await second.json()) as LoginResponse;
  }
  if (body.status === "ok") session.setAccessToken(body.access_token);
  return body;
}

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
  resetMockDb();
  session.setAccessToken(null);
});

describe("turn on two-factor authentication (UP-10)", () => {
  it("gives a new secret and an authenticator link, then turns on with a correct code", async () => {
    await login("ayesha@example.com");
    const setup = await totpApi.setup();
    expect(setup.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(setup.otpauth_uri).toBe(
      `otpauth://totp/Secure%20Vision%20AI%3Aayesha%40example.com?secret=${setup.secret}&issuer=Secure%20Vision%20AI&algorithm=SHA1&digits=6&period=30`,
    );
    const me = await totpApi.enable(totpAt(setup.secret, now));
    expect(me.user.totp_enabled).toBe(true);
    // The secret never comes back with the user.
    expect(JSON.stringify(me)).not.toContain(setup.secret);

    // The next sign-in asks for a code.
    session.setAccessToken(null);
    expect((await login("ayesha@example.com")).status).toBe("totp_required");
    expect((await login("ayesha@example.com", () => totpAt(setup.secret, now))).status).toBe("ok");
  });

  it("refuses a wrong code and keeps 2FA off", async () => {
    await login("ayesha@example.com");
    const setup = await totpApi.setup();
    const wrong = totpAt(setup.secret, now) === "000000" ? "111111" : "000000";
    const error = await failure(totpApi.enable(wrong));
    expect(error.status).toBe(400);
    expect(error.details).toMatchObject({
      fields: { code: "The code is not correct. Check the time on your phone and try again." },
    });
    expect((await getMe()).user.totp_enabled).toBe(false);
  });

  it("needs setup before a code", async () => {
    await login("ayesha@example.com");
    expect((await failure(totpApi.enable("123456"))).message).toBe("Start the setup again to get a new QR code.");
  });

  it("uses only the newest setup", async () => {
    await login("ayesha@example.com");
    const first = await totpApi.setup();
    const second = await totpApi.setup();
    expect(second.secret).not.toBe(first.secret);
    await failure(totpApi.enable(totpAt(first.secret, now)));
    expect((await totpApi.enable(totpAt(second.secret, now))).user.totp_enabled).toBe(true);
  });

  it("does not start setup when 2FA is already on", async () => {
    await login("bilal@example.com", () => totpAt(SEED_TOTP_SECRET, now));
    expect((await failure(totpApi.setup())).message).toBe("Two-factor authentication is already on.");
  });
});

describe("turn off two-factor authentication (UP-10)", () => {
  it("needs the password and a current code", async () => {
    await login("bilal@example.com", () => totpAt(SEED_TOTP_SECRET, now));
    const error = await failure(totpApi.disable({ password: "nope", code: "000000" }));
    expect(error.status).toBe(400);
    expect(error.details).toMatchObject({
      fields: { password: "Your password is not correct.", code: "The code is not correct." },
    });
    const me = await totpApi.disable({ password: SEED_PASSWORDS.homeowner, code: totpAt(SEED_TOTP_SECRET, now) });
    expect(me.user.totp_enabled).toBe(false);
    session.setAccessToken(null);
    expect((await login("bilal@example.com")).status).toBe("ok");
  });

  it("says when 2FA is already off", async () => {
    await login("ayesha@example.com");
    expect((await failure(totpApi.disable({ password: SEED_PASSWORDS.homeowner, code: "123456" }))).message).toBe(
      "Two-factor authentication is already off.",
    );
  });
});

it("encodes base32 so authenticator apps read the same key", () => {
  const bytes = new Uint8Array([72, 101, 108, 108, 111, 33, 222, 173, 190, 239]);
  expect(base32Encode(bytes)).toBe("JBSWY3DPEHPK3PXP");
  expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
});
