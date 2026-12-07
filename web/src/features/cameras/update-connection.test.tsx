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

const cam = () => getDb().cameras.find((c) => c.id === "cam_front_gate")!;
const OLD = { rtsp_url: "rtsp://192.168.1.20:554/stream1", username: "viewer", password: "cam-pass-1" };

async function call(method: string, path: string, body?: unknown, userId = "usr_ayesha") {
  const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === userId)!);
  const res = await fetch(apiUrl(path), {
    method,
    headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, text, body: text ? JSON.parse(text) : null };
}

const change = (details: object, userId?: string) =>
  call("POST", "/cameras/cam_front_gate/connection-change", details, userId);

describe("update connection details only after a successful test (CM-06, mock)", () => {
  it("keeps the old details while testing, then applies the new ones on success", async () => {
    const NEW = { rtsp_url: "rtsp://192.168.1.30/main", username: "admin2", password: "Pa55word!" };
    const started = await change(NEW);
    expect(started.status).toBe(202);
    expect(started.body.connection_change.status).toBe("pending");
    expect(started.text).not.toContain("Pa55word!");
    expect(started.text).not.toContain("192.168.1.30");
    expect(cam()).toMatchObject(OLD);

    clock.advance(SIMULATED_TEST_MS);
    const done = await call("GET", "/cameras/cam_front_gate");
    expect(done.body.connection_change.status).toBe("applied");
    expect(done.body.last_test.status).toBe("success");
    expect(cam()).toMatchObject(NEW);
    expect(cam().connection_change!.candidate).toBeNull();
  });

  it("keeps the old details and drops the new ones when the test fails", async () => {
    await change({ rtsp_url: "rtsp://192.168.1.30/main", username: "admin2", password: "wrong" });
    clock.advance(SIMULATED_TEST_MS);
    const done = await call("GET", "/cameras/cam_front_gate");
    expect(done.body.connection_change.status).toBe("rejected");
    expect(done.body.connection_change.message).toMatch(/rejected the username or password.*current connection details were kept/);
    expect(cam()).toMatchObject(OLD);
    expect(cam().connection_change!.candidate).toBeNull();
  });

  it("allows one change at a time, validates input and is owner-only", async () => {
    const NEW = { rtsp_url: "rtsp://192.168.1.30/main", username: "a", password: "b" };
    await change(NEW);
    expect((await change(NEW)).status).toBe(409);
    expect((await call("POST", "/cameras/cam_backyard/connection-change", { password: "x" })).status).toBe(422);
    expect((await change(NEW, "usr_bilal")).status).toBe(404);
  });
});

describe("Update connection details on the camera page (CM-06)", () => {
  it("starts with empty fields, tests first and shows the result", async () => {
    nav.params = { id: "cam_front_gate" };
    const { user, container } = await renderSignedIn("usr_ayesha", <CameraDetail />);
    await user.click(await screen.findByRole("button", { name: "Update connection details" }));
    expect(screen.getByLabelText("RTSP address")).toHaveValue("");
    expect(screen.getByLabelText("Camera username")).toHaveValue("");
    expect(screen.getByLabelText("Camera password")).toHaveValue("");
    expect(container.innerHTML).not.toContain("cam-pass-1");

    await user.type(screen.getByLabelText("RTSP address"), "rtsp://192.168.1.30/main");
    await user.type(screen.getByLabelText("Camera username"), "admin2");
    await user.type(screen.getByLabelText("Camera password"), "Pa55word!");
    await user.click(screen.getByRole("button", { name: "Test and save" }));

    expect(await screen.findByText("Testing new connection details")).toBeInTheDocument();
    expect(cam()).toMatchObject(OLD);
    clock.advance(SIMULATED_TEST_MS);
    expect(await screen.findByText("Connection details updated", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(cam().password).toBe("Pa55word!");
    expect(container.innerHTML).not.toContain("Pa55word!");
  });

  it("explains a failed test and that nothing changed", async () => {
    nav.params = { id: "cam_front_gate" };
    const { user } = await renderSignedIn("usr_ayesha", <CameraDetail />);
    await user.click(await screen.findByRole("button", { name: "Update connection details" }));
    await user.type(screen.getByLabelText("RTSP address"), "rtsp://unreachable.invalid/x");
    await user.type(screen.getByLabelText("Camera username"), "u");
    await user.type(screen.getByLabelText("Camera password"), "p");
    await user.click(screen.getByRole("button", { name: "Test and save" }));
    clock.advance(SIMULATED_TEST_MS);
    expect(await screen.findByText("Connection details not changed", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText(/current connection details were kept/)).toBeInTheDocument();
    expect(cam()).toMatchObject(OLD);
  });
});
