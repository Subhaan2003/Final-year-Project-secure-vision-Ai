import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { passwordProblem } from "@/lib/validation/password";
import { clock, MINUTE } from "../clock";
import { getDb, SEED_PASSWORDS } from "../db";
import { issueAccessToken } from "../http";
import { sendPasswordLink } from "../mailer";

async function post(path: string, body: unknown) {
  const res = await fetch(apiUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const tokenFromLatestEmail = () => new URL(getDb().emails[0].link).searchParams.get("token")!;
const user = (id: string) => getDb().users.find((u) => u.id === id)!;

describe("mock password reset API (UP-07)", () => {
  it("answers 202 for known and unknown emails alike, emailing only real accounts", async () => {
    expect((await post("/auth/password/forgot", { email: "nobody@example.com" })).status).toBe(202);
    expect(getDb().emails).toHaveLength(0);
    expect((await post("/auth/password/forgot", { email: "Ayesha@Example.com" })).status).toBe(202);
    expect(getDb().emails).toHaveLength(1);
    expect(getDb().emails[0]).toMatchObject({
      to: "ayesha@example.com",
      subject: "Reset your Secure Vision AI password",
    });
    expect(getDb().emails[0].link).toContain("/reset-password?token=");
  });

  it("does not email deactivated accounts", async () => {
    await post("/auth/password/forgot", { email: "sara@example.com" });
    expect(getDb().emails).toHaveLength(0);
  });

  it("rejects a malformed email", async () => {
    expect((await post("/auth/password/forgot", { email: "nope" })).status).toBe(422);
  });

  it("verifies a fresh link and reports its purpose", async () => {
    await post("/auth/password/forgot", { email: "ayesha@example.com" });
    const res = await post("/auth/password/verify", { token: tokenFromLatestEmail() });
    expect(res).toEqual({ status: 200, body: { purpose: "reset", email: "ayesha@example.com" } });
  });

  it("expires links after 15 minutes", async () => {
    await post("/auth/password/forgot", { email: "ayesha@example.com" });
    const token = tokenFromLatestEmail();
    clock.advance(15 * MINUTE);
    const res = await post("/auth/password/verify", { token });
    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe("TOKEN_EXPIRED");
  });

  it("resets the password once; the link cannot be reused", async () => {
    await post("/auth/password/forgot", { email: "ayesha@example.com" });
    const token = tokenFromLatestEmail();
    expect((await post("/auth/password/reset", { token, new_password: "NewPass123" })).status).toBe(204);
    expect(user("usr_ayesha").password).toBe("NewPass123");
    const again = await post("/auth/password/reset", { token, new_password: "Other12345" });
    expect(again.status).toBe(410);
  });

  it("a newer link replaces the older one", async () => {
    await post("/auth/password/forgot", { email: "ayesha@example.com" });
    const first = tokenFromLatestEmail();
    await post("/auth/password/forgot", { email: "ayesha@example.com" });
    expect((await post("/auth/password/verify", { token: first })).body.error.code).toBe("TOKEN_INVALID");
    expect((await post("/auth/password/verify", { token: tokenFromLatestEmail() })).status).toBe(200);
  });

  it("enforces the password policy", async () => {
    await post("/auth/password/forgot", { email: "ayesha@example.com" });
    const res = await post("/auth/password/reset", { token: tokenFromLatestEmail(), new_password: "short1" });
    expect(res.status).toBe(422);
    expect(res.body.error.details.fields.new_password).toBe("Use at least 8 characters.");
    expect(user("usr_ayesha").password).toBe(SEED_PASSWORDS.homeowner);
  });

  it("signs the user out everywhere and clears a lockout", async () => {
    const ayesha = user("usr_ayesha");
    const { access_token } = issueAccessToken(ayesha);
    ayesha.locked_until = clock.now() + 10 * MINUTE;
    ayesha.failed_login_count = 3;
    await post("/auth/password/forgot", { email: "ayesha@example.com" });
    await post("/auth/password/reset", { token: tokenFromLatestEmail(), new_password: "NewPass123" });
    const me = await fetch(apiUrl("/me"), { headers: { Authorization: `Bearer ${access_token}` } });
    expect(me.status).toBe(401);
    expect(ayesha.locked_until).toBeNull();
    expect(ayesha.failed_login_count).toBe(0);
  });

  it("a set-password link activates an invited account", async () => {
    const ayesha = user("usr_ayesha");
    ayesha.status = "invited";
    ayesha.password = null;
    sendPasswordLink(ayesha, "set");
    expect(getDb().emails[0].link).toContain("/set-password?token=");
    const token = tokenFromLatestEmail();
    expect((await post("/auth/password/verify", { token })).body.purpose).toBe("set");
    await post("/auth/password/reset", { token, new_password: "Welcome123" });
    expect(ayesha.status).toBe("active");
    const login = await post("/auth/login", { email: "ayesha@example.com", password: "Welcome123" });
    expect(login.status).toBe(200);
  });
});

describe("password policy", () => {
  it("requires 8+ characters with a letter and a number", () => {
    expect(passwordProblem("abc12")).toBe("Use at least 8 characters.");
    expect(passwordProblem("abcdefgh")).toBe("Include at least one number.");
    expect(passwordProblem("12345678")).toBe("Include at least one letter.");
    expect(passwordProblem("a".repeat(128) + "1")).toBe("Use at most 128 characters.");
    expect(passwordProblem("Secure123")).toBeNull();
    expect(passwordProblem(undefined)).not.toBeNull();
  });
});
