import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { clock, MINUTE } from "../clock";
import { getDb, SEED_PASSWORDS } from "../db";
import { REFRESH_COOKIE } from "../http";

async function post(path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(apiUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}

const login = (email: string, password: string) => post("/auth/login", { email, password });

function refreshCookieFrom(headers: Headers): string {
  const match = (headers.get("Set-Cookie") ?? "").match(new RegExp(`${REFRESH_COOKIE}=([^;]*)`));
  return match?.[1] ?? "";
}

describe("mock auth API", () => {
  it("logs in with valid credentials and returns tokens, user and refresh cookie", async () => {
    const res = await login("Admin@SecureVision.test", SEED_PASSWORDS.admin);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: "ok",
      token_type: "bearer",
      expires_in: 900,
      user: { email: "admin@securevision.test", role: "Administrator" },
    });
    expect(res.body.user).not.toHaveProperty("password");
    expect(refreshCookieFrom(res.headers)).not.toBe("");
  });

  it("gives the same error for an unknown email and a wrong password", async () => {
    const unknown = await login("nobody@example.com", "whatever1");
    const wrong = await login("ayesha@example.com", "wrong-password1");
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
    expect(wrong.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("rejects a deactivated account only after a correct password", async () => {
    expect((await login("sara@example.com", "wrong-password1")).status).toBe(401);
    const res = await login("sara@example.com", SEED_PASSWORDS.homeowner);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ACCOUNT_DEACTIVATED");
  });

  it("returns 422 when fields are missing", async () => {
    const res = await post("/auth/login", { email: "" });
    expect(res.status).toBe(422);
    expect(Object.keys(res.body.error.details.fields)).toEqual(["email", "password"]);
  });

  it("expires access tokens after 15 minutes", async () => {
    const { body } = await login("ayesha@example.com", SEED_PASSWORDS.homeowner);
    const me = () =>
      fetch(apiUrl("/me"), { headers: { Authorization: `Bearer ${body.access_token}` } });
    expect((await me()).status).toBe(200);
    clock.advance(15 * MINUTE);
    expect((await me()).status).toBe(401);
  });

  it("rotates the refresh token and rejects the old one", async () => {
    const first = await login("ayesha@example.com", SEED_PASSWORDS.homeowner);
    const oldToken = refreshCookieFrom(first.headers);
    const refreshed = await post("/auth/refresh", undefined, { Cookie: `${REFRESH_COOKIE}=${oldToken}` });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.access_token).toBeTruthy();
    const newToken = refreshCookieFrom(refreshed.headers);
    expect(newToken).not.toBe(oldToken);
    const reused = await post("/auth/refresh", undefined, { Cookie: `${REFRESH_COOKIE}=${oldToken}` });
    expect(reused.status).toBe(401);
  });

  it("refresh tokens expire after 7 days", async () => {
    const first = await login("ayesha@example.com", SEED_PASSWORDS.homeowner);
    clock.advance(7 * 24 * 60 * MINUTE);
    const res = await post("/auth/refresh", undefined, {
      Cookie: `${REFRESH_COOKIE}=${refreshCookieFrom(first.headers)}`,
    });
    expect(res.status).toBe(401);
  });

  it("logout revokes the access token and the refresh session", async () => {
    const { body, headers } = await login("ayesha@example.com", SEED_PASSWORDS.homeowner);
    const cookie = `${REFRESH_COOKIE}=${refreshCookieFrom(headers)}`;
    const out = await post("/auth/logout", undefined, {
      Authorization: `Bearer ${body.access_token}`,
      Cookie: cookie,
    });
    expect(out.status).toBe(204);
    const me = await fetch(apiUrl("/me"), { headers: { Authorization: `Bearer ${body.access_token}` } });
    expect(me.status).toBe(401);
    expect((await post("/auth/refresh", undefined, { Cookie: cookie })).status).toBe(401);
    expect(getDb().refreshSessions).toHaveLength(0);
  });

  it("GET /me returns the user and the idle timeout setting", async () => {
    const { body } = await login("ayesha@example.com", SEED_PASSWORDS.homeowner);
    const res = await fetch(apiUrl("/me"), { headers: { Authorization: `Bearer ${body.access_token}` } });
    expect(await res.json()).toMatchObject({
      user: { id: "usr_ayesha", role: "Homeowner" },
      session_idle_timeout_minutes: 30,
    });
  });
});
