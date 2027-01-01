import type * as IndexModule from "@/lib/api";
import type * as ZonesModule from "@/lib/api/zones";

/**
 * Live mode: Zones and AI settings use the real backend (as the web since PR #15),
 * with the signed-in user's token. Nothing is answered on the phone.
 */
const BASE = "https://api.example.com/api/v1";

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function loadLive(): { session: typeof IndexModule.session } & typeof ZonesModule {
  const saved = { mode: process.env.EXPO_PUBLIC_API_MODE, url: process.env.EXPO_PUBLIC_API_BASE_URL };
  process.env.EXPO_PUBLIC_API_MODE = "live";
  process.env.EXPO_PUBLIC_API_BASE_URL = BASE;
  try {
    let loaded!: { session: typeof IndexModule.session } & typeof ZonesModule;
    jest.isolateModules(() => {
      const { session } = require("@/lib/api") as typeof IndexModule;
      const zones = require("@/lib/api/zones") as typeof ZonesModule;
      loaded = { session, ...zones };
    });
    return loaded;
  } finally {
    restore("EXPO_PUBLIC_API_MODE", saved.mode);
    restore("EXPO_PUBLIC_API_BASE_URL", saved.url);
  }
}

const reply = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const zone = {
  id: "zon_1",
  camera_id: "cam_1",
  name: "Gate",
  kind: "line",
  points: [
    [0.1, 0.5],
    [0.9, 0.5],
  ],
  direction: "both",
  created_at: "2027-01-01T10:00:00Z",
  updated_at: "2027-01-01T10:00:00Z",
};

let fetchSpy: jest.SpyInstance;

beforeEach(() => {
  fetchSpy = jest.spyOn(globalThis, "fetch");
});

afterEach(() => {
  fetchSpy.mockRestore();
});

function sent(n = 0) {
  const [url, init] = fetchSpy.mock.calls[n] as [string, RequestInit];
  return {
    url,
    method: init.method,
    auth: (init.headers as Record<string, string>).Authorization,
    body: init.body === undefined ? undefined : JSON.parse(init.body as string),
  };
}

it("lists, adds, edits and deletes zones on the real backend with the user's token", async () => {
  const live = loadLive();
  live.session.setAccessToken("real-token");

  fetchSpy.mockResolvedValueOnce(reply(200, { items: [zone] }));
  expect(await live.zonesApi.list("cam 1")).toEqual([zone]);
  expect(sent(0)).toMatchObject({ url: `${BASE}/zones?camera_id=cam%201`, method: "GET", auth: "Bearer real-token" });

  fetchSpy.mockResolvedValueOnce(reply(201, zone));
  const body = { camera_id: "cam_1", name: "Gate", kind: "line" as const, points: zone.points as [number, number][], direction: "both" as const };
  expect(await live.zonesApi.create(body)).toEqual(zone);
  expect(sent(1)).toEqual({ url: `${BASE}/zones`, method: "POST", auth: "Bearer real-token", body });

  fetchSpy.mockResolvedValueOnce(reply(200, { ...zone, name: "Front gate" }));
  const { camera_id: _cameraId, ...fields } = body;
  await live.zonesApi.update("zon_1", { ...fields, name: "Front gate" });
  expect(sent(2)).toMatchObject({ url: `${BASE}/zones/zon_1`, method: "PUT", body: { ...fields, name: "Front gate" } });

  fetchSpy.mockResolvedValueOnce(reply(204));
  await live.zonesApi.remove("zon_1");
  expect(sent(3)).toMatchObject({ url: `${BASE}/zones/zon_1`, method: "DELETE" });
});

it("reads and saves AI settings on the real backend, including the not set up status", async () => {
  const live = loadLive();
  live.session.setAccessToken("real-token");
  const settings = {
    camera_id: "cam_1",
    sensitivity: "medium",
    face_obscured: false,
    pipeline: { status: "not_set_up", message: "No machine has reported AI for this camera, so no video is analysed yet.", since: null },
  };

  fetchSpy.mockResolvedValueOnce(reply(200, settings));
  expect(await live.aiSettingsApi.get("cam_1")).toEqual(settings);
  expect(sent(0)).toMatchObject({ url: `${BASE}/cameras/cam_1/ai-settings`, method: "GET", auth: "Bearer real-token" });

  fetchSpy.mockResolvedValueOnce(reply(200, { ...settings, sensitivity: "high" }));
  await live.aiSettingsApi.update("cam_1", { sensitivity: "high", face_obscured: false });
  expect(sent(1)).toEqual({
    url: `${BASE}/cameras/cam_1/ai-settings`,
    method: "PUT",
    auth: "Bearer real-token",
    body: { sensitivity: "high", face_obscured: false },
  });
});

it("passes on the backend's errors", async () => {
  const live = loadLive();
  live.session.setAccessToken("real-token");
  fetchSpy.mockResolvedValueOnce(reply(404, { error: { code: "NOT_FOUND", message: "Not found." } }));
  await expect(live.zonesApi.list("cam_other")).rejects.toMatchObject({ status: 404, message: "Not found." });
});
