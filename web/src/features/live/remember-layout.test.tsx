import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { getDb, SEED_PASSWORDS } from "@/mocks/db";
import { renderSignedIn } from "@/test/render";
import { LiveMonitoring } from "./live-monitoring";

const ayesha = () => getDb().users.find((u) => u.id === "usr_ayesha")!;

describe("remembered live layout (LM-06)", () => {
  it("saves the chosen layout on the account", async () => {
    const { user } = await renderSignedIn("usr_ayesha", <LiveMonitoring />);
    await screen.findByLabelText("Layout");
    await user.selectOptions(screen.getByLabelText("Layout"), "1x1");
    await waitFor(() => expect(ayesha().preferences.live_layout).toBe("1x1"));
  });

  it("uses the saved layout after the next login", async () => {
    ayesha().preferences.live_layout = "1x1";
    const login = await fetch(apiUrl("/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "ayesha@example.com", password: SEED_PASSWORDS.homeowner }),
    });
    const { access_token } = await login.json();
    const me = await fetch(apiUrl("/me"), { headers: { Authorization: `Bearer ${access_token}` } });
    expect((await me.json()).preferences).toEqual({ live_layout: "1x1" });

    await renderSignedIn("usr_ayesha", <LiveMonitoring />);
    expect(await screen.findByLabelText("Layout")).toHaveValue("1x1");
    await waitFor(() => expect(screen.getAllByRole("figure")).toHaveLength(1));
  });

  it("rejects unknown layouts", async () => {
    const login = await fetch(apiUrl("/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "ayesha@example.com", password: SEED_PASSWORDS.homeowner }),
    });
    const { access_token } = await login.json();
    const res = await fetch(apiUrl("/me/preferences"), {
      method: "PATCH",
      headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ live_layout: "3x3" }),
    });
    expect(res.status).toBe(422);
  });
});
