import { getDb, type MockCamera } from "@/mocks/db";

/** Adds extra cameras for Ayesha's "Home" (test helper). */
export function addTestCameras(count: number, overrides: Partial<MockCamera> = {}): MockCamera[] {
  const base = getDb().cameras.find((c) => c.id === "cam_front_gate")!;
  const added: MockCamera[] = [];
  for (let i = 1; i <= count; i++) {
    const cam: MockCamera = {
      ...base,
      ai_features: { ...base.ai_features },
      id: `cam_test_${i}`,
      name: `Test cam ${i}`,
      location_label: null,
      rtsp_url: `rtsp://192.168.1.${100 + i}:554/stream1`,
      created_at: base.created_at + i,
      ...overrides,
    };
    getDb().cameras.push(cam);
    added.push(cam);
  }
  return added;
}
