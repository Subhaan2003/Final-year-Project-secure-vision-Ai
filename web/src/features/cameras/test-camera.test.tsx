import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { clock } from "@/mocks/clock";
import { getDb } from "@/mocks/db";
import { SIMULATED_TEST_MS } from "@/mocks/handlers/cameras";
import { issueAccessToken } from "@/mocks/http";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { CameraDetail } from "./camera-detail";

const cam = (id = "cam_front_gate") => getDb().cameras.find((c) => c.id === id)!;

async function call(method: string, path: string, userId = "usr_ayesha") {
  const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === userId)!);
  const res = await fetch(apiUrl(path), { method, headers: { Authorization: `Bearer ${access_token}` } });
  const text = await res.text();
  return { status: res.status, text, body: text ? JSON.parse(text) : null };
}

describe("camera connection test API (CM-03, mock on-premises agent)", () => {
  it("starts a test that is pending until the on-premises machine reports back", async () => {
    const started = await call("POST", "/cameras/cam_front_gate/test");
    expect(started.status).toBe(202);
    expect(started.body.last_test).toMatchObject({ status: "pending", completed_at: null });
    expect(started.text).not.toContain("rtsp://");

    expect((await call("POST", "/cameras/cam_front_gate/test")).status).toBe(409);

    clock.advance(SIMULATED_TEST_MS);
    const done = await call("GET", "/cameras/cam_front_gate");
    expect(done.body.last_test).toMatchObject({
      status: "success",
      message: "The on-premises machine connected to the camera stream.",
    });
    expect(done.body.last_test.completed_at).not.toBeNull();
  });

  it("reports an unreachable camera", async () => {
    cam().rtsp_url = "rtsp://unreachable.invalid/stream";
    await call("POST", "/cameras/cam_front_gate/test");
    clock.advance(SIMULATED_TEST_MS);
    const res = await call("GET", "/cameras/cam_front_gate");
    expect(res.body.last_test).toMatchObject({ status: "failed" });
    expect(res.body.last_test.message).toMatch(/timed out/);
    expect(res.text).not.toContain("unreachable.invalid");
  });

  it("reports wrong credentials", async () => {
    cam().password = "wrong";
    await call("POST", "/cameras/cam_front_gate/test");
    clock.advance(SIMULATED_TEST_MS);
    const res = await call("GET", "/cameras/cam_front_gate");
    expect(res.body.last_test.message).toBe("The camera rejected the username or password.");
  });

  it("only the owner can test a camera", async () => {
    expect((await call("POST", "/cameras/cam_front_gate/test", "usr_bilal")).status).toBe(404);
    expect((await call("POST", "/cameras/cam_front_gate/test", "usr_admin")).status).toBe(403);
  });
});

describe("Test connection on the camera page (CM-03)", () => {
  it("shows 'Testing…' and then the result reported by the on-premises machine", async () => {
    nav.params = { id: "cam_front_gate" };
    const { user } = await renderSignedIn("usr_ayesha", <CameraDetail />);
    await user.click(await screen.findByRole("button", { name: "Test connection" }));
    expect(
      await screen.findByText("Waiting for the on-premises machine to test the camera…"),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Testing…").length).toBeGreaterThan(0);

    clock.advance(SIMULATED_TEST_MS);
    expect(
      await screen.findByText("The on-premises machine connected to the camera stream.", {}, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Connected").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Test again" })).toBeEnabled();
  });

  it("shows a failed test", async () => {
    cam().password = "wrong";
    nav.params = { id: "cam_front_gate" };
    const { user } = await renderSignedIn("usr_ayesha", <CameraDetail />);
    await user.click(await screen.findByRole("button", { name: "Test connection" }));
    clock.advance(SIMULATED_TEST_MS);
    expect(
      await screen.findByText("The camera rejected the username or password.", {}, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Failed").length).toBeGreaterThan(0);
  });
});
