import { session } from "@/lib/api";
import { auditApi, homeownersApi, settingsApi } from "@/lib/api/admin";
import { ApiError } from "@/lib/api/errors";
import { setCameraPrivacy } from "@/lib/api/cameras";
import type { LoginResponse } from "@/lib/api/types";
import { settingsSchema } from "@/lib/validation/settings";
import { clock, mockFetch, resetMockDb, SEED_PASSWORDS, SEED_TOTP_SECRET, sentPasswordLinks } from "@/mocks/server";
import { totpAt } from "@/mocks/totp";

let now = 1_800_000_000_000;

async function login(email: string, password: string): Promise<LoginResponse> {
  const res = await mockFetch("https://mock.test/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  let body = (await res.json()) as LoginResponse;
  if (body.status === "totp_required") {
    const second = await mockFetch("https://mock.test/api/v1/auth/login/totp", {
      method: "POST",
      body: JSON.stringify({ mfa_token: body.mfa_token, code: totpAt(SEED_TOTP_SECRET, now) }),
    });
    body = (await second.json()) as LoginResponse;
  }
  if (body.status === "ok") session.setAccessToken(body.access_token);
  return body;
}

const signInAdmin = () => login("admin@securevision.test", SEED_PASSWORDS.admin);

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

describe("Homeowner accounts (UP-02)", () => {
  it("lists, searches and filters Homeowners", async () => {
    await signInAdmin();
    const all = await homeownersApi.list();
    expect(all.items.map((h) => h.full_name)).toEqual(["Ayesha Khan", "Bilal Ahmed", "Sara Malik"]);
    expect(all).toMatchObject({ total: 3, page: 1, page_size: 20 });
    expect((await homeownersApi.list({ search: "bilal" })).items.map((h) => h.email)).toEqual(["bilal@example.com"]);
    expect((await homeownersApi.list({ status: "deactivated" })).items.map((h) => h.full_name)).toEqual(["Sara Malik"]);
  });

  it("creates a Homeowner who is invited by email, and audits it", async () => {
    await signInAdmin();
    now += 1000;
    const created = await homeownersApi.create({ full_name: "Zara Ali", email: " Zara@Example.com ", phone: "+92 300 7654321" });
    expect(created).toMatchObject({ full_name: "Zara Ali", email: "zara@example.com", status: "invited", role: "Homeowner" });
    expect(sentPasswordLinks()).toEqual([{ email: "zara@example.com", kind: "set", at: now }]);
    expect((await homeownersApi.list()).items[0].full_name).toBe("Zara Ali");
    const audit = await auditApi.list({ target_id: created.id });
    expect(audit.items[0]).toMatchObject({ action: "homeowner.created", actor_name: "Platform Administrator" });
    // Invited accounts cannot sign in until they set a password.
    session.setAccessToken(null);
    expect((await login("zara@example.com", "anything1")).status).toBeUndefined();
  });

  it("refuses a taken email and invalid fields", async () => {
    await signInAdmin();
    const taken = await failure(homeownersApi.create({ full_name: "Copy", email: "ayesha@example.com", phone: "+92 300 1111111" }));
    expect(taken.code).toBe("EMAIL_TAKEN");
    expect(taken.details).toMatchObject({ fields: { email: "An account with this email already exists." } });
    const invalid = await failure(homeownersApi.create({ full_name: "Z", email: "nope", phone: "x" }));
    expect(invalid.details).toMatchObject({
      fields: {
        full_name: "Enter the full name (at least 2 characters).",
        email: "Enter a valid email address.",
        phone: "Enter a valid phone number, e.g. +92 300 1234567.",
      },
    });
  });

  it("edits details and records what changed", async () => {
    await signInAdmin();
    const updated = await homeownersApi.update("usr_ayesha", { phone: "+92 301 0000000" });
    expect(updated.phone).toBe("+92 301 0000000");
    const [entry] = (await auditApi.list({ target_id: "usr_ayesha" })).items;
    expect(entry).toMatchObject({
      action: "homeowner.updated",
      details: { phone: { from: "+92 300 1234567", to: "+92 301 0000000" } },
    });
  });

  it("deactivates (signing the Homeowner out) and reactivates (UP-09)", async () => {
    await login("ayesha@example.com", SEED_PASSWORDS.homeowner);
    const ayeshaToken = session.getAccessToken();
    await signInAdmin();
    expect((await homeownersApi.deactivate("usr_ayesha")).status).toBe("deactivated");
    expect((await failure(homeownersApi.deactivate("usr_ayesha"))).message).toBe("This account is already deactivated.");
    // Ayesha's session no longer works.
    const res = await mockFetch("https://mock.test/api/v1/me", { headers: { Authorization: `Bearer ${ayeshaToken}` } });
    expect(res.status).toBe(401);
    expect((await homeownersApi.reactivate("usr_ayesha")).status).toBe("active");
    expect((await failure(homeownersApi.reactivate("usr_ayesha"))).message).toBe("This account is not deactivated.");
  });

  it("resets two-factor authentication (UP-10 recovery)", async () => {
    await signInAdmin();
    expect((await homeownersApi.resetTwoFactor("usr_bilal")).totp_enabled).toBe(false);
    expect((await failure(homeownersApi.resetTwoFactor("usr_bilal"))).message).toBe(
      "Two-factor authentication is already off for this account.",
    );
    session.setAccessToken(null);
    expect((await login("bilal@example.com", SEED_PASSWORDS.homeowner)).status).toBe("ok");
  });

  it("resends the set-password link only to invited Homeowners", async () => {
    await signInAdmin();
    const created = await homeownersApi.create({ full_name: "Zara Ali", email: "zara@example.com", phone: "+92 300 7654321" });
    await homeownersApi.sendPasswordLink(created.id);
    expect(sentPasswordLinks()).toHaveLength(2);
    expect((await failure(homeownersApi.sendPasswordLink("usr_ayesha"))).message).toBe(
      "This Homeowner has already set a password. They can use “Forgot password”.",
    );
  });

  it("is for Administrators only", async () => {
    await login("ayesha@example.com", SEED_PASSWORDS.homeowner);
    expect((await failure(homeownersApi.list())).status).toBe(403);
    expect((await failure(settingsApi.get())).status).toBe(403);
    expect((await failure(auditApi.list())).status).toBe(403);
  });

  it("says not found for an unknown or Administrator account", async () => {
    await signInAdmin();
    expect((await failure(homeownersApi.get("usr_admin"))).status).toBe(404);
    expect((await failure(homeownersApi.get("usr_nobody"))).status).toBe(404);
  });
});

describe("platform settings (UP-06)", () => {
  it("starts with the defaults and audits each change", async () => {
    await signInAdmin();
    expect(await settingsApi.get()).toMatchObject({
      retention_days: 30,
      session_idle_timeout_minutes: 30,
      alert_cooldown_minutes: 5,
      updated_by_name: null,
    });
    now += 1000;
    const updated = await settingsApi.update({ retention_days: 45, alert_cooldown_minutes: 5 });
    expect(updated).toMatchObject({ retention_days: 45, updated_by_name: "Platform Administrator" });
    const [entry] = (await auditApi.list()).items;
    expect(entry).toMatchObject({
      action: "settings.updated",
      target_label: "Platform settings",
      details: { retention_days: { from: 30, to: 45 } },
    });
  });

  it("refuses values outside the allowed range", async () => {
    await signInAdmin();
    const error = await failure(settingsApi.update({ session_idle_timeout_minutes: 5 }));
    expect(error.details).toMatchObject({
      fields: { session_idle_timeout_minutes: "Enter a whole number from 15 to 120 minutes." },
    });
    expect(settingsSchema.safeParse({ retention_days: "7", session_idle_timeout_minutes: "120", alert_cooldown_minutes: "1" }).success).toBe(true);
  });
});

it("audits privacy mode changes by Homeowners (CM-09)", async () => {
  await login("ayesha@example.com", SEED_PASSWORDS.homeowner);
  await setCameraPrivacy("cam_front_gate", true);
  await signInAdmin();
  const [entry] = (await auditApi.list()).items;
  expect(entry).toMatchObject({ action: "camera.privacy_on", actor_name: "Ayesha Khan", target_label: "Front gate (Home)" });
});
