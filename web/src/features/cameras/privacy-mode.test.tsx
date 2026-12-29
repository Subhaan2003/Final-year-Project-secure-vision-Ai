import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { getDb } from "@/mocks/db";
import { issueAccessToken } from "@/mocks/http";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { AiSettings } from "./ai-settings";
import { CameraDetail } from "./camera-detail";
import { CamerasList } from "./cameras-list";

const cam = (id = "cam_front_gate") => getDb().cameras.find((c) => c.id === id)!;

async function setPrivacy(id: string, enabled: unknown, userId = "usr_ayesha") {
  const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === userId)!);
  const res = await fetch(apiUrl(`/cameras/${id}/privacy`), {
    method: "POST",
    headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  return { status: res.status, body: await res.json() };
}

describe("privacy mode API (CM-09, mock)", () => {
  it("stops AI processing and writes the change to the audit log", async () => {
    const on = await setPrivacy("cam_front_gate", true);
    expect(on.body).toMatchObject({ privacy_mode: true, ai_active: false });
    expect(getDb().audit[0]).toMatchObject({
      action: "camera.privacy_on",
      actor_id: "usr_ayesha",
      target_type: "camera",
      target_id: "cam_front_gate",
      target_label: "Front gate (Home)",
    });
    const off = await setPrivacy("cam_front_gate", false);
    expect(off.body).toMatchObject({ privacy_mode: false, ai_active: false });
    expect(getDb().audit[0].action).toBe("camera.privacy_off");
  });

  it("does not audit a no-op, validates input and is owner-only", async () => {
    await setPrivacy("cam_front_gate", false);
    expect(getDb().audit).toHaveLength(0);
    expect((await setPrivacy("cam_front_gate", "yes")).status).toBe(422);
    expect((await setPrivacy("cam_front_gate", true, "usr_bilal")).status).toBe(404);
  });
});

describe("privacy mode in the UI (CM-09)", () => {
  it("camera page switch turns it on and shows the badge", async () => {
    nav.params = { id: "cam_front_gate" };
    const { user } = await renderSignedIn("usr_ayesha", <CameraDetail />);
    const toggle = await screen.findByRole("switch", { name: "Privacy mode" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await user.click(toggle);
    expect(await screen.findByText("Privacy mode", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Privacy mode" })).toHaveAttribute("aria-checked", "true");
    expect(cam().privacy_mode).toBe(true);
  });

  it("list shows the Privacy mode badge and does not ask for attention", async () => {
    cam().privacy_mode = true;
    await renderSignedIn("usr_ayesha", <CamerasList />);
    const row = (await screen.findByRole("link", { name: "Front gate" })).closest("tr")!;
    expect(within(row).getByText("Privacy mode")).toBeInTheDocument();
    expect(screen.queryByText("Needs attention")).not.toBeInTheDocument();
  });

  it("AI settings page says AI is stopped", async () => {
    cam().privacy_mode = true;
    nav.params = { id: "cam_front_gate" };
    await renderSignedIn("usr_ayesha", <AiSettings />);
    expect(await screen.findByText("Privacy mode is on")).toBeInTheDocument();
  });
});
