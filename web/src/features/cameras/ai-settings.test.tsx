import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { getDb } from "@/mocks/db";
import { issueAccessToken } from "@/mocks/http";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { AiSettings } from "./ai-settings";

const cam = (id = "cam_front_gate") => getDb().cameras.find((c) => c.id === id)!;
const ALL_ON = { person_tracking: true, unauthorized_entry: true, suspicious_activity: true, fire_smoke: true };

async function put(id: string, body: unknown, userId = "usr_ayesha") {
  const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === userId)!);
  const res = await fetch(apiUrl(`/cameras/${id}/ai-features`), {
    method: "PUT",
    headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

describe("per-camera AI features API (CM-05, mock)", () => {
  it("switches each feature for one camera only", async () => {
    const res = await put("cam_front_gate", { ...ALL_ON, fire_smoke: false });
    expect(res.status).toBe(200);
    expect(res.body.ai_features.fire_smoke).toBe(false);
    expect(cam("cam_backyard").ai_features.fire_smoke).toBe(true);
  });

  it("fire and smoke works without person tracking; the others do not", async () => {
    expect((await put("cam_front_gate", { ...ALL_ON, person_tracking: false, unauthorized_entry: false, suspicious_activity: false })).status).toBe(200);
    const bad = await put("cam_front_gate", { ...ALL_ON, person_tracking: false });
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.body.error.details.fields).sort()).toEqual(["suspicious_activity", "unauthorized_entry"]);
  });

  it("rejects unknown features (exactly four) and other owners", async () => {
    expect((await put("cam_front_gate", { ...ALL_ON, face_recognition: true })).status).toBe(422);
    expect((await put("cam_front_gate", ALL_ON, "usr_bilal")).status).toBe(404);
  });

  it("new cameras start with all four on", async () => {
    const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === "usr_ayesha")!);
    const res = await fetch(apiUrl("/cameras"), {
      method: "POST",
      headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ property_id: "prp_ayesha_home", name: "New", rtsp_url: "rtsp://10.9.9.9/x", username: "u", password: "p" }),
    });
    expect((await res.json()).ai_features).toEqual(ALL_ON);
  });
});

describe("AI settings page (CM-05)", () => {
  it("shows exactly the four switches and saves a change", async () => {
    nav.params = { id: "cam_front_gate" };
    const { user } = await renderSignedIn("usr_ayesha", <AiSettings />);
    const switches = await screen.findAllByRole("switch");
    expect(switches.map((s) => s.getAttribute("aria-checked"))).toEqual(["true", "true", "true", "true"]);
    expect(screen.queryByText(/face recognition/i, { selector: "[role=switch] *" })).toBeNull();
    expect(screen.getByRole("button", { name: "Save settings" })).toBeDisabled();

    await user.click(screen.getByRole("switch", { name: "Fire and smoke" }));
    expect(screen.getByRole("switch", { name: "Fire and smoke" })).toHaveAttribute("aria-checked", "false");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("AI settings saved for this camera.")).toBeInTheDocument();
    expect(cam().ai_features.fire_smoke).toBe(false);
  });

  it("turning off person tracking switches off and locks the features that need it", async () => {
    nav.params = { id: "cam_front_gate" };
    const { user } = await renderSignedIn("usr_ayesha", <AiSettings />);
    await user.click(await screen.findByRole("switch", { name: "Person detection and tracking" }));
    const entry = screen.getByRole("switch", { name: "Potential unauthorized entry" });
    expect(entry).toHaveAttribute("aria-checked", "false");
    expect(entry).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Fire and smoke" })).toBeEnabled();
    expect(screen.getAllByText("Turn on person detection and tracking first.")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("AI settings saved for this camera.")).toBeInTheDocument();
    expect(cam().ai_features).toEqual({ person_tracking: false, unauthorized_entry: false, suspicious_activity: false, fire_smoke: true });
  });
});
