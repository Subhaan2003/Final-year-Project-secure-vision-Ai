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

  it("no longer accepts credentials through PATCH (CM-06 uses a tested change)", async () => {
    const res = await call("PATCH", "/cameras/cam_front_gate", "usr_ayesha", {
      credentials: { rtsp_url: "rtsp://10.1.1.1/new", username: "u", password: "p" },
    });
    expect(res.status).toBe(422);
    expect((await call("PATCH", "/cameras/cam_front_gate", "usr_ayesha", { password: "x" })).status).toBe(422);
    expect(cam()!.rtsp_url).toBe("rtsp://192.168.1.20:554/stream1");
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
