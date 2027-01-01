import { session } from "@/lib/api";
import {
  changeCameraConnection,
  createCamera,
  getCamera,
  listCameras,
  removeCamera,
  testCamera,
  updateCamera,
} from "@/lib/api/cameras";
import { ApiError } from "@/lib/api/errors";
import type { LoginResponse } from "@/lib/api/types";
import { cameraCredentialsSchema, newCameraSchema, normalizeRtspUrl, parseRtspUrl } from "@/lib/validation/camera";
import { clock, mockFetch, resetMockDb, SEED_PASSWORDS, SEED_TOTP_SECRET, SIMULATED_TEST_MS } from "@/mocks/server";
import { totpAt } from "@/mocks/totp";

async function signIn(email = "ayesha@example.com", password: string = SEED_PASSWORDS.homeowner): Promise<void> {
  const res = await mockFetch("https://mock.test/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  let body = (await res.json()) as LoginResponse;
  if (body.status === "totp_required") {
    const second = await mockFetch("https://mock.test/api/v1/auth/login/totp", {
      method: "POST",
      body: JSON.stringify({ mfa_token: body.mfa_token, code: totpAt(SEED_TOTP_SECRET, now) }),
    });
    body = (await second.json()) as LoginResponse;
  }
  if (body.status !== "ok") throw new Error("expected ok");
  session.setAccessToken(body.access_token);
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
  }
  throw new Error("expected an ApiError");
}

/** Every key of the returned object, deeply: none may carry a secret. */
function keysOf(value: unknown): string[] {
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([k, v]) => [k, ...keysOf(v)]);
}

const newCamera = {
  property_id: "prp_ayesha_parents",
  name: "Porch",
  location_label: "Porch",
  rtsp_url: "rtsp://192.168.1.50:554/stream1",
  username: "admin",
  password: "s3cret-pass",
};

let now = 1_800_000_000_000;

beforeEach(async () => {
  now = 1_800_000_000_000;
  clock.now = () => now;
  resetMockDb();
  await signIn();
});

describe("add a camera (CM-01, CM-08)", () => {
  it("adds a camera with all four AI features on and never returns the connection details", async () => {
    const camera = await createCamera(newCamera);
    expect(camera).toMatchObject({
      name: "Porch",
      location_label: "Porch",
      property_id: "prp_ayesha_parents",
      property_name: "Parents' house",
      has_credentials: true,
      status: "online",
      ai_features: { person_tracking: true, unauthorized_entry: true, suspicious_activity: true, fire_smoke: true },
    });
    expect(keysOf(camera).filter((k) => /^(rtsp_url|username|password)$/.test(k))).toEqual([]);
    expect(JSON.stringify(camera)).not.toMatch(/s3cret-pass|192\.168\.1\.50|admin/);
    expect((await listCameras("prp_ayesha_parents")).map((c) => c.name)).toEqual(["Porch"]);
  });

  it("keeps an empty location as no location", async () => {
    const camera = await createCamera({ ...newCamera, location_label: "" });
    expect(camera.location_label).toBeNull();
  });

  it("refuses the same stream twice at one property, naming the camera but not the address", async () => {
    const error = await failure(
      createCamera({ ...newCamera, property_id: "prp_ayesha_home", rtsp_url: "RTSP://192.168.1.20/stream1/" }),
    );
    expect(error.status).toBe(409);
    expect(error.code).toBe("DUPLICATE_STREAM");
    expect(error.message).toBe("This stream is already added as “Front gate” at Home. Nothing was saved.");
    expect(error.message).not.toMatch(/192\.168/);
  });

  it("allows the same private address at a different property", async () => {
    const camera = await createCamera({ ...newCamera, rtsp_url: "rtsp://192.168.1.20:554/stream1" });
    expect(camera.property_id).toBe("prp_ayesha_parents");
  });

  it("checks the fields with the web's messages", async () => {
    const error = await failure(
      createCamera({ property_id: "", name: "P", rtsp_url: "http://cam", username: "", password: "" }),
    );
    expect(error.status).toBe(422);
    expect(error.details).toMatchObject({
      fields: {
        property_id: "Choose the property where this camera is installed.",
        name: "Enter a camera name (at least 2 characters), e.g. “Front gate”.",
        rtsp_url: "The address must start with rtsp:// or rtsps://.",
        username: "Enter the camera's username.",
        password: "Enter the camera's password.",
      },
    });
  });

  it("only adds cameras to the Homeowner's own properties", async () => {
    const error = await failure(createCamera({ ...newCamera, property_id: "prp_bilal_home" }));
    expect(error.details).toMatchObject({ fields: { property_id: "Choose one of your properties." } });
  });

  it("shows the camera as not reachable when the on-premises machine cannot connect", async () => {
    const camera = await createCamera({ ...newCamera, rtsp_url: "rtsp://unreachable.local/stream" });
    expect(camera).toMatchObject({ status: "offline", error_reason: "no_response" });
  });
});

describe("edit and remove (CM-02, CM-07)", () => {
  it("changes the name, location and property", async () => {
    now += 1000;
    const camera = await updateCamera("cam_backyard", {
      name: "Back lawn",
      location_label: "Garden",
      property_id: "prp_ayesha_parents",
    });
    expect(camera).toMatchObject({ name: "Back lawn", location_label: "Garden", property_name: "Parents' house" });
    expect(camera.updated_at).not.toBe(camera.created_at);
  });

  it("clears the location with an empty label", async () => {
    expect((await updateCamera("cam_front_gate", { location_label: "" })).location_label).toBeNull();
  });

  it("does not let a move create a duplicate at the new property", async () => {
    await createCamera({ ...newCamera, rtsp_url: "rtsp://192.168.1.21:554/stream1" });
    const error = await failure(updateCamera("cam_backyard", { property_id: "prp_ayesha_parents" }));
    expect(error.code).toBe("DUPLICATE_STREAM");
    expect((await getCamera("cam_backyard")).property_id).toBe("prp_ayesha_home");
  });

  it("refuses connection details in an edit", async () => {
    const error = await failure(updateCamera("cam_front_gate", { rtsp_url: "rtsp://x/y" } as never));
    expect(error.status).toBe(422);
  });

  it("removes a camera", async () => {
    await removeCamera("cam_backyard");
    expect((await failure(getCamera("cam_backyard"))).status).toBe(404);
    expect((await listCameras()).map((c) => c.name)).toEqual(["Front gate"]);
  });

  it("treats another Homeowner's camera as not found", async () => {
    await signIn("bilal@example.com");
    expect((await failure(updateCamera("cam_front_gate", { name: "Mine" }))).status).toBe(404);
    expect((await failure(removeCamera("cam_front_gate"))).status).toBe(404);
    expect((await failure(testCamera("cam_front_gate"))).status).toBe(404);
  });
});

describe("connection test (CM-03)", () => {
  it("waits for the on-premises machine, then shows the result", async () => {
    const started = await testCamera("cam_front_gate");
    expect(started.last_test).toMatchObject({
      status: "pending",
      message: "Waiting for the on-premises machine to test the camera…",
      completed_at: null,
    });
    expect((await failure(testCamera("cam_front_gate"))).message).toBe(
      "A connection test is already running for this camera.",
    );
    now += SIMULATED_TEST_MS;
    expect((await getCamera("cam_front_gate")).last_test).toMatchObject({
      status: "success",
      message: "The on-premises machine connected to the camera stream.",
    });
  });
});

describe("update connection details (CM-06)", () => {
  it("uses new details only after they pass the test", async () => {
    const pending = await changeCameraConnection("cam_front_gate", {
      rtsp_url: "rtsp://192.168.1.30:554/main",
      username: "viewer2",
      password: "new-pass",
    });
    expect(pending.connection_change?.status).toBe("pending");
    expect(JSON.stringify(pending)).not.toMatch(/new-pass|192\.168\.1\.30|viewer2/);
    expect((await failure(changeCameraConnection("cam_front_gate", newCamera))).message).toBe(
      "New connection details are already being tested.",
    );
    now += SIMULATED_TEST_MS;
    const applied = await getCamera("cam_front_gate");
    expect(applied.connection_change).toMatchObject({
      status: "applied",
      message: "The new connection details passed the test and are now in use.",
    });
    expect(applied.last_test?.status).toBe("success");
  });

  it("keeps the old details when the new ones fail", async () => {
    await changeCameraConnection("cam_front_gate", {
      rtsp_url: "rtsp://192.168.1.30:554/main",
      username: "viewer",
      password: "wrong",
    });
    now += SIMULATED_TEST_MS;
    const camera = await getCamera("cam_front_gate");
    expect(camera.connection_change).toMatchObject({
      status: "rejected",
      message:
        "The new details failed the test: The camera rejected the username or password. Your current connection details were kept.",
    });
    expect(camera.status).toBe("online");
  });

  it("refuses a stream that is already another camera at this property", async () => {
    const error = await failure(
      changeCameraConnection("cam_front_gate", {
        rtsp_url: "rtsp://192.168.1.21:554/stream1",
        username: "viewer",
        password: "x",
      }),
    );
    expect(error.code).toBe("DUPLICATE_STREAM");
    expect(error.message).toMatch(/“Backyard”/);
  });
});

describe("camera rules on the phone", () => {
  // React Native's URL cannot read rtsp:// host names, so the app parses them itself.
  it("reads RTSP addresses like the web's URL parser", () => {
    expect(parseRtspUrl("rtsp://192.168.1.20:554/stream1")).toEqual({
      scheme: "rtsp:",
      hasUserInfo: false,
      hostname: "192.168.1.20",
      port: "554",
      path: "/stream1",
      search: "",
    });
    expect(parseRtspUrl("rtsps://cam.local")?.hostname).toBe("cam.local");
    expect(parseRtspUrl("rtsp://[fe80::1]:8554/live?ch=1")).toMatchObject({ hostname: "[fe80::1]", search: "?ch=1" });
    expect(parseRtspUrl("rtsp://user:pass@cam/stream")?.hasUserInfo).toBe(true);
    expect(parseRtspUrl("not a url")).toBeNull();
    expect(parseRtspUrl("rtsp://cam:99999/x")).toBeNull();
  });

  it("gives the web's message for each address problem", () => {
    const message = (rtsp_url: string) =>
      cameraCredentialsSchema.safeParse({ rtsp_url, username: "u", password: "p" }).error?.issues[0].message;
    expect(message("rtsp://192.168.1.20:554/stream1")).toBeUndefined();
    expect(message("")).toBe("Enter the camera's RTSP address.");
    expect(message("camera at home")).toBe("Enter a valid address, e.g. rtsp://<camera-ip>:554/stream1.");
    expect(message("http://192.168.1.20/stream")).toBe("The address must start with rtsp:// or rtsps://.");
    expect(message("rtsp:///stream")).toBe("The address must include the camera's IP or host name.");
    expect(message("rtsp://admin:1234@192.168.1.20/stream")).toBe(
      "Remove the username and password from the address and enter them in their own fields.",
    );
  });

  it("treats small differences in an address as the same stream", () => {
    expect(normalizeRtspUrl("RTSP://Cam.Local/stream/")).toBe(normalizeRtspUrl("rtsp://cam.local:554/stream"));
    expect(normalizeRtspUrl("rtsps://cam.local/x")).toBe("rtsps://cam.local:322/x");
  });

  it("rejects extra fields in a new camera", () => {
    expect(newCameraSchema.safeParse({ ...newCamera, owner_id: "x" }).success).toBe(false);
  });
});
