import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { getDb, SEED_PASSWORDS } from "../db";
import { issueAccessToken } from "../http";

function tokenFor(id: string) {
  return issueAccessToken(getDb().users.find((u) => u.id === id)!).access_token;
}

async function call(method: string, path: string, token: string, body?: unknown) {
  const res = await fetch(apiUrl(path), {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const newHomeowner = { full_name: "Usman Tariq", email: "Usman@Example.com", phone: "+92 301 2223334" };

describe("mock Homeowner management API (UP-02)", () => {
  it("is Administrator-only", async () => {
    const homeowner = tokenFor("usr_ayesha");
    expect((await call("GET", "/admin/homeowners", homeowner)).status).toBe(403);
    expect((await call("POST", "/admin/homeowners", homeowner, newHomeowner)).status).toBe(403);
    expect((await call("GET", "/admin/audit-log", homeowner)).status).toBe(403);
    expect((await call("GET", "/admin/homeowners", "no-token")).status).toBe(401);
  });

  it("lists only Homeowners, with search and status filters", async () => {
    const admin = tokenFor("usr_admin");
    const all = await call("GET", "/admin/homeowners", admin);
    expect(all.body.total).toBe(3);
    expect(all.body.items.every((h: { role: string }) => h.role === "Homeowner")).toBe(true);
    expect(all.body.items[0]).not.toHaveProperty("password");
    expect(all.body.items[0]).not.toHaveProperty("totp_secret");
    const search = await call("GET", "/admin/homeowners?search=bilal", admin);
    expect(search.body.items.map((h: { email: string }) => h.email)).toEqual(["bilal@example.com"]);
    const deactivated = await call("GET", "/admin/homeowners?status=deactivated", admin);
    expect(deactivated.body.items.map((h: { id: string }) => h.id)).toEqual(["usr_sara"]);
  });

  it("creates an invited Homeowner, emails a set-password link and audits it", async () => {
    const admin = tokenFor("usr_admin");
    const res = await call("POST", "/admin/homeowners", admin, newHomeowner);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ email: "usman@example.com", status: "invited", role: "Homeowner" });
    expect(getDb().emails[0]).toMatchObject({
      to: "usman@example.com",
      subject: "Set your Secure Vision AI password",
    });
    expect(getDb().emails[0].link).toContain("/set-password?token=");
    expect(getDb().audit[0]).toMatchObject({
      action: "homeowner.created",
      actor_id: "usr_admin",
      target_id: res.body.id,
    });
    // No password yet, so the invited Homeowner cannot sign in.
    const login = await fetch(apiUrl("/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "usman@example.com", password: "anything1" }),
    });
    expect(login.status).toBe(401);
  });

  it("rejects duplicate emails (case-insensitive) and invalid fields", async () => {
    const admin = tokenFor("usr_admin");
    const dup = await call("POST", "/admin/homeowners", admin, { ...newHomeowner, email: "AYESHA@example.com" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details.fields.email).toBe("An account with this email already exists.");
    const bad = await call("POST", "/admin/homeowners", admin, { full_name: "A", email: "x", phone: "abc" });
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.body.error.details.fields).sort()).toEqual(["email", "full_name", "phone"]);
  });

  it("updates details, audits only the changed fields, and keeps emails unique", async () => {
    const admin = tokenFor("usr_admin");
    const res = await call("PATCH", "/admin/homeowners/usr_ayesha", admin, {
      full_name: "Ayesha Khan",
      phone: "+92 300 9999999",
    });
    expect(res.status).toBe(200);
    expect(res.body.phone).toBe("+92 300 9999999");
    expect(getDb().audit[0]).toMatchObject({
      action: "homeowner.updated",
      details: { phone: { from: "+92 300 1234567", to: "+92 300 9999999" } },
    });
    const clash = await call("PATCH", "/admin/homeowners/usr_ayesha", admin, { email: "bilal@example.com" });
    expect(clash.status).toBe(409);
    expect((await call("PATCH", "/admin/homeowners/usr_admin", admin, { phone: "+92 300 1111111" })).status).toBe(404);
  });

  it("deactivation signs the Homeowner out and blocks sign-in", async () => {
    const admin = tokenFor("usr_admin");
    const ayeshaToken = tokenFor("usr_ayesha");
    const res = await call("POST", "/admin/homeowners/usr_ayesha/deactivate", admin);
    expect(res.body.status).toBe("deactivated");
    expect((await call("GET", "/me", ayeshaToken)).status).toBe(401);
    const login = await fetch(apiUrl("/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "ayesha@example.com", password: SEED_PASSWORDS.homeowner }),
    });
    expect(login.status).toBe(403);
    expect(getDb().audit[0].action).toBe("homeowner.deactivated");
    expect((await call("POST", "/admin/homeowners/usr_ayesha/deactivate", admin)).status).toBe(409);
  });

  it("resends a set-password link only to invited Homeowners", async () => {
    const admin = tokenFor("usr_admin");
    const created = await call("POST", "/admin/homeowners", admin, newHomeowner);
    expect((await call("POST", `/admin/homeowners/${created.body.id}/send-password-link`, admin)).status).toBe(204);
    expect(getDb().emails).toHaveLength(2);
    expect((await call("POST", "/admin/homeowners/usr_ayesha/send-password-link", admin)).status).toBe(409);
  });

  it("filters the audit log by account", async () => {
    const admin = tokenFor("usr_admin");
    await call("PATCH", "/admin/homeowners/usr_ayesha", admin, { phone: "+92 300 9999999" });
    await call("PATCH", "/admin/homeowners/usr_bilal", admin, { phone: "+92 300 8888888" });
    const all = await call("GET", "/admin/audit-log", admin);
    expect(all.body.total).toBe(2);
    const ayesha = await call("GET", "/admin/audit-log?target_id=usr_ayesha", admin);
    expect(ayesha.body.items).toHaveLength(1);
  });
});
