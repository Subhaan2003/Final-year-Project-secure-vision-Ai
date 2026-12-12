import { http, HttpResponse } from "msw";
import { apiUrl } from "@/lib/config";
import { clock } from "../clock";
import { getDb, resetDb, saveDb, type CameraHealth, type MockEmail } from "../db";
import { probeCamera, setHealth } from "./cameras";

/**
 * Mock-only developer endpoints (no FastAPI equivalent): read captured
 * emails and reset the mock data. Used by /dev/mailbox.
 */
export const devHandlers = [
  http.get(apiUrl("/__mock/emails"), () =>
    HttpResponse.json<{ items: (Omit<MockEmail, "sent_at"> & { sent_at: string })[] }>({
      items: getDb().emails.map((e) => ({ ...e, sent_at: new Date(e.sent_at).toISOString() })),
    }),
  ),
  http.post(apiUrl("/__mock/reset"), () => {
    resetDb();
    return new HttpResponse(null, { status: 204 });
  }),

  /** Camera list for the simulation panel (mock only; includes the demo health). */
  http.get(apiUrl("/__mock/cameras"), () =>
    HttpResponse.json({
      items: getDb().cameras.map((c) => ({
        id: c.id,
        name: c.name,
        owner: getDb().users.find((u) => u.id === c.owner_id)?.email ?? "",
        health: c.health,
        override: c.sim_override,
      })),
    }),
  ),
  /** Simulate what the on-premises machine reports for a camera (CM-04). */
  http.post(apiUrl("/__mock/cameras/:id/simulate"), async ({ params, request }) => {
    const camera = getDb().cameras.find((c) => c.id === params.id);
    if (!camera) return new HttpResponse(null, { status: 404 });
    const { health } = (await request.json()) as { health: CameraHealth | null };
    camera.sim_override = health;
    setHealth(camera, health ?? probeCamera(camera));
    camera.updated_at = clock.now();
    saveDb();
    return new HttpResponse(null, { status: 204 });
  }),

  /** Drop a camera's stream for a few seconds to show reconnection (LM-08). */
  http.post(apiUrl("/__mock/cameras/:id/interrupt"), async ({ params, request }) => {
    const camera = getDb().cameras.find((c) => c.id === params.id);
    if (!camera) return new HttpResponse(null, { status: 404 });
    const { seconds } = (await request.json()) as { seconds: number };
    camera.interrupted_until = clock.now() + Math.min(Math.max(seconds, 1), 120) * 1000;
    saveDb();
    return new HttpResponse(null, { status: 204 });
  }),
];
