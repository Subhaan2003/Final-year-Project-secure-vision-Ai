import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { rtspUrlSchema } from "@/lib/validation/camera";
import { getDb } from "@/mocks/db";
import { issueAccessToken } from "@/mocks/http";
import { nav, setUrl } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { CameraDetail } from "./camera-detail";
import { CamerasList } from "./cameras-list";
import { NewCamera } from "./new-camera";

const SECRET = { rtsp_url: "rtsp://10.0.0.99:554/live", username: "camadmin", password: "S3cret-Cam!" };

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

/** Asserts a raw response body contains no RTSP URL or camera credential. */
function expectNoCredentials(text: string) {
  expect(text).not.toMatch(/rtsps?:\/\//i);
  expect(text).not.toMatch(/"(rtsp_url|username|password)"/);
  for (const value of [SECRET.rtsp_url, SECRET.username, SECRET.password, "cam-pass-1", "viewer"]) {
    expect(text).not.toContain(value);
  }
}

describe("cameras API (CM-01, mock)", () => {
  it("creates a camera and never returns the RTSP URL or credentials", async () => {
    const created = await call("POST", "/cameras", "usr_ayesha", {
      property_id: "prp_ayesha_home",
      name: "Garage",
      ...SECRET,
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      name: "Garage",
      property_id: "prp_ayesha_home",
      property_name: "Home",
      has_credentials: true,
      last_test: null,
    });
    expectNoCredentials(created.text);
    expectNoCredentials((await call("GET", "/cameras", "usr_ayesha")).text);
    expectNoCredentials((await call("GET", `/cameras/${created.body.id}`, "usr_ayesha")).text);
    // Stored server-side (encrypted in the real backend) for the on-premises machine.
    expect(getDb().cameras.find((c) => c.id === created.body.id)).toMatchObject(SECRET);
  });

  it("only lets Homeowners add cameras to their own properties", async () => {
    const other = await call("POST", "/cameras", "usr_ayesha", {
      property_id: "prp_bilal_home",
      name: "Sneaky",
      ...SECRET,
    });
    expect(other.status).toBe(422);
    expect(other.body.error.details.fields.property_id).toBe("Choose one of your properties.");
    expect((await call("POST", "/cameras", "usr_admin", { property_id: "prp_ayesha_home", name: "X", ...SECRET })).status).toBe(403);
    expect((await call("GET", "/cameras", "usr_bilal")).body.items).toEqual([]);
    expect((await call("GET", "/cameras/cam_front_gate", "usr_bilal")).status).toBe(404);
  });

  it("validates fields", async () => {
    const bad = await call("POST", "/cameras", "usr_ayesha", {
      property_id: "",
      name: "",
      rtsp_url: "http://cam",
      username: "",
      password: "",
    });
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.body.error.details.fields).sort()).toEqual([
      "name",
      "password",
      "property_id",
      "rtsp_url",
      "username",
    ]);
  });
});

describe("RTSP address validation", () => {
  const problem = (v: string) => {
    const r = rtspUrlSchema.safeParse(v);
    return r.success ? null : r.error.issues[0].message;
  };
  it("accepts rtsp:// and rtsps:// addresses", () => {
    expect(problem("rtsp://192.168.1.20:554/stream1")).toBeNull();
    expect(problem("rtsps://cam.local/live")).toBeNull();
  });
  it("rejects other schemes, junk and inline credentials", () => {
    expect(problem("http://192.168.1.20")).toBe("The address must start with rtsp:// or rtsps://.");
    expect(problem("not a url")).toMatch(/Enter a valid address/);
    expect(problem("rtsp://admin:pw@192.168.1.20/")).toMatch(/Remove the username and password/);
  });
});

describe("Cameras screens (CM-01)", () => {
  it("lists cameras with their property and status", async () => {
    await renderSignedIn("usr_ayesha", <CamerasList />);
    expect(await screen.findByRole("link", { name: "Front gate" })).toHaveAttribute(
      "href",
      "/homeowner/cameras/cam_front_gate",
    );
    expect(within(screen.getByRole("table")).getAllByText("Online")).toHaveLength(2);
  });

  it("filters by property", async () => {
    const { user } = await renderSignedIn("usr_ayesha", <CamerasList />);
    await screen.findByText("Front gate");
    await user.selectOptions(screen.getByLabelText("Property"), "prp_ayesha_parents");
    expect(await screen.findByText("No cameras yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add your first camera" })).toHaveAttribute(
      "href",
      "/homeowner/cameras/new?property_id=prp_ayesha_parents",
    );
    expect(screen.getByRole("link", { name: "Add camera" })).toHaveAttribute(
      "href",
      "/homeowner/cameras/new?property_id=prp_ayesha_parents",
    );
  });

  it("asks for a property first when there is none", async () => {
    getDb().properties = getDb().properties.filter((p) => p.owner_id !== "usr_ayesha");
    await renderSignedIn("usr_ayesha", <CamerasList />);
    expect(await screen.findByText("Add a property first")).toBeInTheDocument();
  });

  it("adds a camera; the camera page shows no credentials", async () => {
    setUrl("/homeowner/cameras/new?property_id=prp_ayesha_parents");
    const { user, unmount } = await renderSignedIn("usr_ayesha", <NewCamera />);
    expect(await screen.findByLabelText("Property")).toHaveValue("prp_ayesha_parents");
    expect(screen.getByText(/stored encrypted/)).toBeInTheDocument();

    await user.type(screen.getByLabelText("Camera name"), "Garage");
    await user.type(screen.getByLabelText("RTSP address"), SECRET.rtsp_url);
    await user.type(screen.getByLabelText("Camera username"), SECRET.username);
    await user.type(screen.getByLabelText("Camera password"), SECRET.password);
    await user.click(screen.getByRole("button", { name: "Add camera" }));

    await waitFor(() => expect(nav.push).toHaveBeenCalled());
    const created = getDb().cameras.find((c) => c.name === "Garage")!;
    expect(created).toMatchObject({ property_id: "prp_ayesha_parents", ...SECRET });
    expect(nav.push).toHaveBeenCalledWith(`/homeowner/cameras/${created.id}?added=1`);
    unmount();

    nav.params = { id: created.id };
    setUrl(`/homeowner/cameras/${created.id}?added=1`);
    const page = await renderSignedIn("usr_ayesha", <CameraDetail />);
    expect(await screen.findByText("Camera added.")).toBeInTheDocument();
    expect(screen.getByText("Saved securely (hidden)")).toBeInTheDocument();
    expectNoCredentials(page.container.innerHTML);
  });

  it("shows field errors for an RTSP address with inline credentials", async () => {
    const { user } = await renderSignedIn("usr_ayesha", <NewCamera />);
    await user.selectOptions(await screen.findByLabelText("Property"), "prp_ayesha_home");
    await user.type(screen.getByLabelText("Camera name"), "Garage");
    await user.type(screen.getByLabelText("RTSP address"), "rtsp://admin:pw@10.0.0.9/live");
    await user.type(screen.getByLabelText("Camera username"), "admin");
    await user.type(screen.getByLabelText("Camera password"), "pw");
    await user.click(screen.getByRole("button", { name: "Add camera" }));
    expect(await screen.findByText(/Remove the username and password from the address/)).toBeInTheDocument();
    expect(getDb().cameras).toHaveLength(2);
  });
});
