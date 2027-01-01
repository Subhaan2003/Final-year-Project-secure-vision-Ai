import { getMe } from "@/lib/api/auth";
import { listCameras } from "@/lib/api/cameras";
import { ApiError } from "@/lib/api/errors";
import { previewFetch, resetPreviewSync } from "@/lib/api/preview";
import type { Camera, MeResponse } from "@/lib/api/types";
import { resetPreviewData } from "@/mocks/preview";

/**
 * Live mode: the preview screens are answered on the phone. Only GET /me and
 * GET /cameras (real endpoints) are read; preview requests never reach fetch.
 */
jest.mock("@/lib/api/auth", () => ({ getMe: jest.fn() }));
jest.mock("@/lib/api/cameras", () => ({ listCameras: jest.fn() }));

const camera = (id: string, name: string, extra: Partial<Camera> = {}): Camera => ({
  id,
  property_id: "prp_1",
  property_name: "Home",
  name,
  location_label: null,
  has_credentials: true,
  status: "online",
  last_seen_at: new Date().toISOString(),
  error_reason: null,
  last_test: null,
  ai_features: { person_tracking: true, unauthorized_entry: true, suspicious_activity: true, fire_smoke: true },
  privacy_mode: false,
  ai_active: true,
  connection_change: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  ...extra,
});

const me = (role: "Homeowner" | "Administrator"): MeResponse =>
  ({ user: { id: "real_user", role, full_name: "Real User" } }) as unknown as MeResponse;

async function call(path: string, init?: RequestInit) {
  const res = await previewFetch(`https://api.example.com/api/v1${path}`, init);
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
}

let fetchSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  resetPreviewSync();
  resetPreviewData();
  fetchSpy = jest.spyOn(globalThis, "fetch").mockImplementation(() => {
    throw new Error("the preview must not use the network");
  });
});

afterEach(() => {
  fetchSpy.mockRestore();
});

it("uses the real cameras, picks scenes by name and never calls the network", async () => {
  jest.mocked(getMe).mockResolvedValue(me("Homeowner"));
  jest.mocked(listCameras).mockResolvedValue([
    camera("c1", "Main entrance"),
    camera("c2", "Garden"),
    camera("c3", "Garage", { status: "error", error_reason: "wrong_password" }),
  ]);

  const gate = await call("/zones?camera_id=c1");
  expect(gate.body.items.map((z: { name: string }) => z.name)).toEqual(["Gate approach", "Boundary wall", "Porch", "Street"]);
  const lawn = await call("/zones?camera_id=c2");
  expect(lawn.body.items.map((z: { name: string }) => z.name)).toEqual(["Lawn", "Neighbour's tree"]);
  expect((await call("/zones?camera_id=c3")).body.items).toEqual([]);

  const created = await call("/zones", {
    method: "POST",
    body: JSON.stringify({ camera_id: "c3", name: "Door", kind: "line", points: [[0, 0], [1, 1]], direction: "both" }),
  });
  expect(created.status).toBe(201);
  expect((await call("/zones?camera_id=c3")).body.items).toHaveLength(1);

  const ai = await call("/cameras/c3/ai-settings");
  expect(ai.body.pipeline).toMatchObject({ status: "error", message: "The camera rejected its login, so there is no video to analyse." });

  // Only preview paths are answered here.
  expect((await call("/cameras")).status).toBe(404);

  // /me and /cameras are read once and reused for a short time.
  expect(getMe).toHaveBeenCalledTimes(1);
  expect(fetchSpy).not.toHaveBeenCalled();
});

it("refuses an Administrator and passes on errors from the real API", async () => {
  jest.mocked(getMe).mockResolvedValue(me("Administrator"));
  expect((await call("/zones")).status).toBe(403);
  expect(listCameras).not.toHaveBeenCalled();

  resetPreviewSync();
  jest.mocked(getMe).mockRejectedValue(new ApiError(401, "UNAUTHORIZED", "Please sign in."));
  const refused = await call("/zones");
  expect(refused.status).toBe(401);
  expect(refused.body.error.message).toBe("Please sign in.");
});
