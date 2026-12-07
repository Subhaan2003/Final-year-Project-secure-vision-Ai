import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { getDb } from "@/mocks/db";
import { issueAccessToken } from "@/mocks/http";
import { renderSignedIn } from "@/test/render";
import { PlatformSettingsPage } from "./platform-settings";

async function patch(body: unknown, userId = "usr_admin") {
  const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === userId)!);
  const res = await fetch(apiUrl("/admin/settings"), {
    method: "PATCH",
    headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

describe("platform settings API (UP-06, mock)", () => {
  it("has the agreed defaults", () => {
    expect(getDb().settings).toMatchObject({
      retention_days: 30,
      session_idle_timeout_minutes: 30,
      alert_cooldown_minutes: 5,
    });
  });

  it("enforces the agreed ranges", async () => {
    for (const body of [
      { retention_days: 6 },
      { retention_days: 91 },
      { session_idle_timeout_minutes: 14 },
      { session_idle_timeout_minutes: 121 },
      { alert_cooldown_minutes: 0 },
      { alert_cooldown_minutes: 31 },
      { alert_cooldown_minutes: 2.5 },
    ]) {
      const res = await patch(body);
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
    for (const body of [
      { retention_days: 7 },
      { retention_days: 90 },
      { session_idle_timeout_minutes: 15 },
      { session_idle_timeout_minutes: 120 },
      { alert_cooldown_minutes: 1 },
      { alert_cooldown_minutes: 30 },
    ]) {
      expect((await patch(body)).status, JSON.stringify(body)).toBe(200);
    }
  });

  it("rejects unknown fields", async () => {
    expect((await patch({ face_recognition: true })).status).toBe(422);
  });

  it("audits every change with before/after values", async () => {
    await patch({ alert_cooldown_minutes: 10, retention_days: 30 });
    expect(getDb().audit[0]).toMatchObject({
      action: "settings.updated",
      actor_id: "usr_admin",
      details: { alert_cooldown_minutes: { from: 5, to: 10 } },
    });
    expect(getDb().audit[0].details).not.toHaveProperty("retention_days");
  });

  it("the new idle timeout reaches users through /me", async () => {
    await patch({ session_idle_timeout_minutes: 60 });
    const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === "usr_ayesha")!);
    const me = await fetch(apiUrl("/me"), { headers: { Authorization: `Bearer ${access_token}` } });
    expect((await me.json()).session_idle_timeout_minutes).toBe(60);
  });

  it("is Administrator-only", async () => {
    expect((await patch({ retention_days: 60 }, "usr_ayesha")).status).toBe(403);
  });
});

describe("Platform settings screen (UP-06)", () => {
  it("shows current values with allowed ranges", async () => {
    await renderSignedIn("usr_admin", <PlatformSettingsPage />);
    expect(await screen.findByLabelText("Retention period (days)")).toHaveValue(30);
    expect(screen.getByLabelText("Session idle timeout (minutes)")).toHaveValue(30);
    expect(screen.getByLabelText("Alert cooldown (minutes)")).toHaveValue(5);
    expect(screen.getByText(/Allowed: 7–90 days\. Default: 30\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save settings" })).toBeDisabled();
  });

  it("validates ranges before saving", async () => {
    const { user } = await renderSignedIn("usr_admin", <PlatformSettingsPage />);
    const cooldown = await screen.findByLabelText("Alert cooldown (minutes)");
    await user.clear(cooldown);
    await user.type(cooldown, "45");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("Enter a whole number from 1 to 30 minutes.")).toBeInTheDocument();
    expect(getDb().settings.alert_cooldown_minutes).toBe(5);
  });

  it("saves a change and records it", async () => {
    const { user } = await renderSignedIn("usr_admin", <PlatformSettingsPage />);
    const retention = await screen.findByLabelText("Retention period (days)");
    await user.clear(retention);
    await user.type(retention, "60");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText(/Settings saved/)).toBeInTheDocument();
    expect(getDb().settings.retention_days).toBe(60);
    expect(await screen.findByText(/by Platform Administrator/)).toBeInTheDocument();
    expect(getDb().audit[0].details).toEqual({ retention_days: { from: 30, to: 60 } });
  });

  it("'Use defaults' fills the agreed defaults", async () => {
    getDb().settings.alert_cooldown_minutes = 20;
    const { user } = await renderSignedIn("usr_admin", <PlatformSettingsPage />);
    expect(await screen.findByLabelText("Alert cooldown (minutes)")).toHaveValue(20);
    await user.click(screen.getByRole("button", { name: "Use defaults" }));
    expect(screen.getByLabelText("Alert cooldown (minutes)")).toHaveValue(5);
  });
});
