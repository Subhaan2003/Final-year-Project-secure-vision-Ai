import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { getDb } from "@/mocks/db";
import { issueAccessToken } from "@/mocks/http";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { CameraDetail } from "./camera-detail";
import { CamerasList } from "./cameras-list";
import { NewCamera } from "./new-camera";

async function call(method: string, path: string, body?: unknown) {
  const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === "usr_ayesha")!);
  const res = await fetch(apiUrl(path), {
    method,
    headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

describe("location label (CM-07)", () => {
  it("API stores, trims, clears and limits the label", async () => {
    const created = await call("POST", "/cameras", {
      property_id: "prp_ayesha_home",
      name: "Garage cam",
      location_label: "  Garage ",
      rtsp_url: "rtsp://10.0.0.5/s",
      username: "u",
      password: "p",
    });
    expect(created.body.location_label).toBe("Garage");
    const cleared = await call("PATCH", `/cameras/${created.body.id}`, { location_label: "" });
    expect(cleared.body.location_label).toBeNull();
    const tooLong = await call("PATCH", `/cameras/${created.body.id}`, { location_label: "x".repeat(41) });
    expect(tooLong.status).toBe(422);
  });

  it("shows in the camera list", async () => {
    await renderSignedIn("usr_ayesha", <CamerasList />);
    const row = (await screen.findByRole("link", { name: "Front gate" })).closest("tr")!;
    expect(within(row).getByText("Gate")).toBeInTheDocument();
  });

  it("shows on the camera page and can be edited", async () => {
    nav.params = { id: "cam_front_gate" };
    const { user } = await renderSignedIn("usr_ayesha", <CameraDetail />);
    expect(await screen.findByText("Gate · Home")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Edit camera" }));
    const field = screen.getByLabelText("Location");
    expect(field).toHaveValue("Gate");
    await user.clear(field);
    await user.type(field, "Driveway");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Driveway · Home")).toBeInTheDocument();
  });

  it("can be set when adding a camera, with suggestions", async () => {
    const { user, container } = await renderSignedIn("usr_ayesha", <NewCamera />);
    await user.selectOptions(await screen.findByLabelText("Property"), "prp_ayesha_home");
    expect(container.querySelectorAll("#camera-location-suggestions option").length).toBeGreaterThan(3);
    await user.type(screen.getByLabelText("Camera name"), "Porch cam");
    await user.type(screen.getByLabelText("Location"), "Porch");
    await user.type(screen.getByLabelText("RTSP address"), "rtsp://10.0.0.8/s");
    await user.type(screen.getByLabelText("Camera username"), "u");
    await user.type(screen.getByLabelText("Camera password"), "p");
    await user.click(screen.getByRole("button", { name: "Add camera" }));
    await waitFor(() => expect(getDb().cameras.find((c) => c.name === "Porch cam")?.location_label).toBe("Porch"));
  });
});
