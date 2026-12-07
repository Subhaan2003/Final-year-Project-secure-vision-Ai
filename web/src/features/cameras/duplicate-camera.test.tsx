import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { normalizeRtspUrl } from "@/lib/validation/camera";
import { getDb } from "@/mocks/db";
import { issueAccessToken } from "@/mocks/http";
import { renderSignedIn } from "@/test/render";
import { NewCamera } from "./new-camera";

async function call(method: string, path: string, body: unknown, userId = "usr_ayesha") {
  const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === userId)!);
  const res = await fetch(apiUrl(path), {
    method,
    headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, text, body: JSON.parse(text) };
}

const add = (property_id: string, rtsp_url: string, name = "Copy") =>
  call("POST", "/cameras", { property_id, name, rtsp_url, username: "u", password: "p" });

describe("duplicate stream check (CM-08)", () => {
  it("normalises addresses before comparing", () => {
    expect(normalizeRtspUrl("RTSP://192.168.1.20/stream1/")).toBe("rtsp://192.168.1.20:554/stream1");
    expect(normalizeRtspUrl("rtsp://192.168.1.20:554/stream1")).toBe("rtsp://192.168.1.20:554/stream1");
    expect(normalizeRtspUrl("rtsps://Cam.Local/live")).toBe("rtsps://cam.local:322/live");
    expect(normalizeRtspUrl("rtsp://10.0.0.1/a?channel=2")).not.toBe(normalizeRtspUrl("rtsp://10.0.0.1/a?channel=1"));
  });

  it("refuses the same stream at the same property, names the existing camera and saves nothing", async () => {
    const before = getDb().cameras.length;
    const res = await add("prp_ayesha_home", "RTSP://192.168.1.20/stream1/");
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("DUPLICATE_STREAM");
    expect(res.body.error.message).toBe("This stream is already added as “Front gate” at Home. Nothing was saved.");
    expect(res.text).not.toContain("192.168.1.20");
    expect(getDb().cameras).toHaveLength(before);
  });

  it("allows the same private address at a different property", async () => {
    expect((await add("prp_ayesha_parents", "rtsp://192.168.1.20:554/stream1")).status).toBe(201);
  });

  it("does not let a connection update create a duplicate", async () => {
    const moved = await call("POST", "/cameras/cam_backyard/connection-change", {
      rtsp_url: "rtsp://192.168.1.20/stream1",
      username: "u",
      password: "p",
    });
    expect(moved.status).toBe(409);
    expect(getDb().cameras.find((c) => c.id === "cam_backyard")!.rtsp_url).toBe("rtsp://192.168.1.21:554/stream1");
  });

  it("Add camera shows a clear message and keeps the form", async () => {
    const before = getDb().cameras.length;
    const { user } = await renderSignedIn("usr_ayesha", <NewCamera />);
    await user.selectOptions(await screen.findByLabelText("Property"), "prp_ayesha_home");
    await user.type(screen.getByLabelText("Camera name"), "Gate again");
    await user.type(screen.getByLabelText("RTSP address"), "rtsp://192.168.1.20:554/stream1");
    await user.type(screen.getByLabelText("Camera username"), "u");
    await user.type(screen.getByLabelText("Camera password"), "p");
    await user.click(screen.getByRole("button", { name: "Add camera" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already added as “Front gate” at Home");
    expect(screen.getByLabelText("RTSP address")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Camera name")).toHaveValue("Gate again");
    expect(getDb().cameras).toHaveLength(before);
  });
});
