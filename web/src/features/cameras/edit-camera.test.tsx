import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { getDb } from "@/mocks/db";
import { issueAccessToken } from "@/mocks/http";
import { nav, setUrl } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { CameraDetail } from "./camera-detail";
import { CamerasList } from "./cameras-list";

const cam = (id = "cam_front_gate") => getDb().cameras.find((c) => c.id === id);

async function call(method: string, path: string, userId: string, body?: unknown) {
  const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === userId)!);
  const res = await fetch(apiUrl(path), {
    method,
    headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, text, body: text ? JSON.parse(text) : null };
}

describe("edit/remove camera API (CM-02, mock)", () => {
  it("renames and moves a camera between the owner's properties", async () => {
    const res = await call("PATCH", "/cameras/cam_front_gate", "usr_ayesha", {
      name: "Main gate",
      property_id: "prp_ayesha_parents",
    });
    expect(res.body).toMatchObject({ name: "Main gate", property_name: "Parents' house" });
    const other = await call("PATCH", "/cameras/cam_front_gate", "usr_ayesha", { property_id: "prp_bilal_home" });
    expect(other.status).toBe(422);
  });

  it("replaces credentials as a whole, never returns them, and clears the old test", async () => {
    cam()!.last_test = { requested_at: 0, completes_at: 0, outcome: "success", message: "ok" };
    const credentials = { rtsp_url: "rtsp://10.1.1.1/new", username: "newuser", password: "N3w-pass!" };
    const res = await call("PATCH", "/cameras/cam_front_gate", "usr_ayesha", { credentials });
    expect(res.status).toBe(200);
    expect(res.text).not.toContain("N3w-pass!");
    expect(res.text).not.toContain("rtsp://");
    expect(res.body.last_test).toBeNull();
    expect(cam()).toMatchObject(credentials);

    const partial = await call("PATCH", "/cameras/cam_front_gate", "usr_ayesha", {
      credentials: { password: "only-this" },
    });
    expect(partial.status).toBe(422);
    expect(partial.body.error.details.fields).toHaveProperty("credentials.rtsp_url");
  });

  it("rejects direct credential fields (credentials must be replaced together)", async () => {
    const res = await call("PATCH", "/cameras/cam_front_gate", "usr_ayesha", { password: "x" });
    expect(res.status).toBe(422);
  });

  it("removes a camera; other owners cannot touch it", async () => {
    expect((await call("DELETE", "/cameras/cam_front_gate", "usr_bilal")).status).toBe(404);
    expect((await call("PATCH", "/cameras/cam_front_gate", "usr_bilal", { name: "Mine" })).status).toBe(404);
    expect((await call("DELETE", "/cameras/cam_front_gate", "usr_ayesha")).status).toBe(204);
    expect(cam()).toBeUndefined();
    expect((await call("GET", "/cameras/cam_front_gate", "usr_ayesha")).status).toBe(404);
  });
});

describe("Camera page: edit and remove (CM-02)", () => {
  it("edits the name", async () => {
    nav.params = { id: "cam_front_gate" };
    const { user } = await renderSignedIn("usr_ayesha", <CameraDetail />);
    await user.click(await screen.findByRole("button", { name: "Edit camera" }));
    const name = screen.getByLabelText("Camera name");
    await user.clear(name);
    await user.type(name, "Main gate");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Changes saved.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Main gate" })).toBeInTheDocument();
  });

  it("'Replace credentials' starts with empty fields and saves new ones", async () => {
    nav.params = { id: "cam_front_gate" };
    const { user, container } = await renderSignedIn("usr_ayesha", <CameraDetail />);
    await user.click(await screen.findByRole("button", { name: "Replace credentials" }));
    expect(screen.getByLabelText("RTSP address")).toHaveValue("");
    expect(screen.getByLabelText("Camera username")).toHaveValue("");
    expect(screen.getByLabelText("Camera password")).toHaveValue("");
    expect(container.innerHTML).not.toContain("192.168.1.20");
    expect(container.innerHTML).not.toContain("cam-pass-1");

    await user.type(screen.getByLabelText("RTSP address"), "rtsp://192.168.1.30:554/main");
    await user.type(screen.getByLabelText("Camera username"), "admin2");
    await user.type(screen.getByLabelText("Camera password"), "Pa55word!");
    await user.click(screen.getByRole("button", { name: "Save new credentials" }));
    expect(await screen.findByText(/New connection details saved/)).toBeInTheDocument();
    expect(cam()).toMatchObject({
      rtsp_url: "rtsp://192.168.1.30:554/main",
      username: "admin2",
      password: "Pa55word!",
    });
    expect(container.innerHTML).not.toContain("Pa55word!");
  });

  it("removes the camera after confirmation", async () => {
    nav.params = { id: "cam_backyard" };
    const { user } = await renderSignedIn("usr_ayesha", <CameraDetail />);
    await user.click(await screen.findByRole("button", { name: "Remove camera" }));
    const dialog = screen.getByRole("dialog", { name: "Remove Backyard?" });
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/homeowner/cameras?removed=1"));
    expect(cam("cam_backyard")).toBeUndefined();
  });

  it("the list confirms the removal", async () => {
    setUrl("/homeowner/cameras?removed=1");
    await renderSignedIn("usr_ayesha", <CamerasList />);
    expect(await screen.findByText("Camera removed.")).toBeInTheDocument();
  });
});
