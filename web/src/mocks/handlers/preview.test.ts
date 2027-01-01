import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { clock, DAY } from "../clock";
import { getDb } from "../db";
import { issueAccessToken } from "../http";
import { preview } from "../preview/store";

function tokenFor(id: string) {
  return issueAccessToken(getDb().users.find((u) => u.id === id)!).access_token;
}

async function call(method: string, path: string, body?: unknown, userId = "usr_ayesha") {
  const res = await fetch(apiUrl(path), {
    method,
    headers: { Authorization: `Bearer ${tokenFor(userId)}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const SECRET_KEYS = ["rtsp_url", "username", "password", "owner_id"];

describe("mock events API (EE-01..04, EE-07, UE-10)", () => {
  it("lists only the signed-in Homeowner's events, newest first, without secrets", async () => {
    const res = await call("GET", "/events?page_size=50");
    expect(res.status).toBe(200);
    expect(res.body.total).toBeGreaterThan(50);
    const times = res.body.items.map((e: { occurred_at: string }) => Date.parse(e.occurred_at));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    for (const key of SECRET_KEYS) expect(JSON.stringify(res.body)).not.toContain(`"${key}"`);
    // Bilal has no cameras, so no events.
    expect((await call("GET", "/events", undefined, "usr_bilal")).body.total).toBe(0);
    expect((await call("GET", "/events", undefined, "usr_admin")).status).toBe(403);
  });

  it("filters by type, camera, zone, review state and date, and paginates", async () => {
    const zone = (await call("GET", "/events?type=zone_entry&page_size=100")).body;
    expect(zone.items.every((e: { type: string; zone_id: string }) => e.type === "zone_entry" && e.zone_id)).toBe(true);
    const zoneId = zone.items[0].zone_id;
    const byZone = (await call("GET", `/events?zone_id=${zoneId}&page_size=100`)).body;
    expect(byZone.items.every((e: { zone_id: string }) => e.zone_id === zoneId)).toBe(true);
    const cam = (await call("GET", "/events?camera_id=cam_backyard&page_size=100")).body;
    expect(cam.items.every((e: { camera_id: string }) => e.camera_id === "cam_backyard")).toBe(true);
    const open = (await call("GET", "/events?reviewed=no&page_size=100")).body;
    expect(open.items.every((e: { review: { status: string } }) => e.review.status === "unreviewed")).toBe(true);
    const from = new Date(clock.now() - 2 * DAY).toISOString();
    const recent = (await call("GET", `/events?from=${encodeURIComponent(from)}&page_size=100`)).body;
    expect(recent.items.every((e: { occurred_at: string }) => e.occurred_at >= from)).toBe(true);
    const page2 = (await call("GET", "/events?page=2&page_size=10")).body;
    expect(page2.page).toBe(2);
    expect(page2.items).toHaveLength(10);
    const oldest = (await call("GET", "/events?sort=oldest&page_size=2")).body.items;
    expect(Date.parse(oldest[0].occurred_at)).toBeLessThanOrEqual(Date.parse(oldest[1].occurred_at));
  });

  it("marks a false alarm only with a valid reason (SA-07, FS-07) and records the review", async () => {
    const event = (await call("GET", "/events?reviewed=no&page_size=1")).body.items[0];
    expect((await call("POST", `/events/${event.id}/review`, { status: "false_alarm" })).status).toBe(422);
    expect((await call("POST", `/events/${event.id}/review`, { status: "false_alarm", reason: "Made up" })).status).toBe(422);
    const ok = await call("POST", `/events/${event.id}/review`, { status: "false_alarm", reason: "Other", note: " windy " });
    expect(ok.status).toBe(200);
    expect(ok.body.review).toMatchObject({ status: "false_alarm", reason: "Other", note: "windy" });
    expect(ok.body.review.reviewed_at).not.toBeNull();
    const confirmed = await call("POST", `/events/${event.id}/review`, { status: "confirmed" });
    expect(confirmed.body.review).toMatchObject({ status: "confirmed", reason: null });
    expect((await call("GET", `/events/${event.id}`, undefined, "usr_bilal")).status).toBe(404);
  });

  it("deletes evidence older than the retention period (EE-08)", async () => {
    const before = (await call("GET", "/evidence-retention")).body;
    expect(before.retention_days).toBe(30);
    expect(before.total_items).toBeGreaterThan(0);
    getDb().settings.retention_days = 7;
    const after = (await call("GET", "/evidence-retention")).body;
    expect(after.total_items).toBeLessThan(before.total_items);
    expect(Date.parse(after.oldest_at)).toBeGreaterThanOrEqual(clock.now() - 7 * DAY);
    // The events stay; only their snapshots and clips are gone.
    const old = preview().events.filter((e) => e.occurred_at < clock.now() - 7 * DAY && e.owner_id === "usr_ayesha");
    expect(old.length).toBeGreaterThan(0);
    const one = (await call("GET", `/events/${old[0].id}`)).body;
    expect(one).toMatchObject({ media: { evidence_id: null }, evidence_delete_at: null });
  });
});

describe("mock zones API (UE-01, UE-02, UE-06..08, SA-01, PD-05)", () => {
  const square = [[0.1, 0.1], [0.3, 0.1], [0.3, 0.3], [0.1, 0.3]];

  it("creates, edits and deletes zones and lines per camera", async () => {
    const created = await call("POST", "/zones", { camera_id: "cam_backyard", name: "Shed", kind: "restricted", points: square, direction: null });
    expect(created.status).toBe(201);
    const line = await call("POST", "/zones", { camera_id: "cam_backyard", name: "Fence", kind: "line", points: [[0, 0.5], [1, 0.5]], direction: "out" });
    expect(line.body).toMatchObject({ kind: "line", direction: "out" });
    const listed = (await call("GET", "/zones?camera_id=cam_backyard")).body.items.map((z: { name: string }) => z.name);
    expect(listed).toEqual(expect.arrayContaining(["Lawn", "Shed", "Fence"]));
    const edited = await call("PUT", `/zones/${created.body.id}`, { name: "Garden shed", kind: "loitering", points: square, direction: null });
    expect(edited.body).toMatchObject({ name: "Garden shed", kind: "loitering", camera_id: "cam_backyard" });
    expect((await call("DELETE", `/zones/${created.body.id}`)).status).toBe(204);
    expect((await call("DELETE", `/zones/${line.body.id}`, undefined, "usr_bilal")).status).toBe(404);
  });

  it("validates shapes, direction, names and ownership", async () => {
    const bad = async (body: object) => (await call("POST", "/zones", { camera_id: "cam_backyard", name: "X", kind: "restricted", points: square, direction: null, ...body })).body.error.details.fields;
    expect(await bad({ points: square.slice(0, 2) })).toHaveProperty("points");
    expect(await bad({ points: [[0.1, 0.1], [1.5, 0.2], [0.3, 0.3]] })).toHaveProperty("points");
    expect(await bad({ kind: "line", points: square })).toHaveProperty("points");
    expect(await bad({ kind: "line", points: [[0, 0], [1, 1]], direction: "sideways" })).toHaveProperty("direction");
    expect(await bad({ name: "lawn" })).toHaveProperty("name"); // same name on this camera
    expect(await bad({ kind: "face_recognition" })).toHaveProperty("kind");
    expect((await call("POST", "/zones", { camera_id: "cam_backyard", name: "Y", kind: "restricted", points: square }, "usr_bilal")).status).toBe(404);
    expect((await call("GET", "/zones?camera_id=cam_backyard", undefined, "usr_bilal")).status).toBe(404);
  });
});

describe("mock AI settings API (PD-04, PD-06, SA-08)", () => {
  it("defaults to medium sensitivity with the face-obscured indicator off, and never says the AI is running", async () => {
    const res = await call("GET", "/cameras/cam_front_gate/ai-settings");
    expect(res.body).toMatchObject({ sensitivity: "medium", face_obscured: false, pipeline: { status: "not_set_up", since: null } });
    const cam = getDb().cameras.find((c) => c.id === "cam_front_gate")!;
    cam.privacy_mode = true;
    expect((await call("GET", "/cameras/cam_front_gate/ai-settings")).body.pipeline.status).toBe("stopped");
  });

  it("turns the face-obscured indicator off together with suspicious activity", async () => {
    await call("PUT", "/cameras/cam_front_gate/ai-settings", { sensitivity: "high", face_obscured: true });
    const features = { person_tracking: true, unauthorized_entry: true, suspicious_activity: false, fire_smoke: true };
    expect((await call("PUT", "/cameras/cam_front_gate/ai-features", features)).status).toBe(200);
    expect((await call("GET", "/cameras/cam_front_gate/ai-settings")).body).toMatchObject({ sensitivity: "high", face_obscured: false });
  });

  it("needs suspicious activity on before the face-obscured indicator can be turned on", async () => {
    expect((await call("PUT", "/cameras/cam_backyard/ai-settings", { sensitivity: "high", face_obscured: true })).status).toBe(422);
    const ok = await call("PUT", "/cameras/cam_front_gate/ai-settings", { sensitivity: "high", face_obscured: true });
    expect(ok.body).toMatchObject({ sensitivity: "high", face_obscured: true });
    expect((await call("PUT", "/cameras/cam_front_gate/ai-settings", { sensitivity: "max", face_obscured: false })).status).toBe(422);
  });
});

describe("mock incidents API (IM-01..IM-08)", () => {
  async function newIncident() {
    const event = (await call("GET", "/events?reviewed=no&page_size=1")).body.items[0];
    return (await call("POST", "/incidents", { title: "Someone at the gate", severity: "low", event_id: event.id })).body;
  }

  it("creates an incident from an event, once", async () => {
    const incident = await newIncident();
    expect(incident).toMatchObject({ status: "open", severity: "low", title: "Someone at the gate" });
    const again = await call("POST", "/incidents", { title: "Again", severity: "low", event_id: incident.event_ids[0] });
    expect(again.status).toBe(409);
    expect((await call("GET", "/incidents?status=open")).body.items.some((i: { id: string }) => i.id === incident.id)).toBe(true);
    expect((await call("GET", "/incidents", undefined, "usr_bilal")).body.items).toHaveLength(0);
  });

  it("changes status, escalates and needs a reason to reopen, logging each step", async () => {
    const { id } = await newIncident();
    expect((await call("POST", `/incidents/${id}/escalate`, { reason: "no" })).status).toBe(422);
    expect((await call("POST", `/incidents/${id}/escalate`, { reason: "x".repeat(201) })).status).toBe(422);
    expect((await call("POST", `/incidents/${id}/escalate`, { reason: "Seen twice tonight" })).body.severity).toBe("medium");
    expect((await call("POST", `/incidents/${id}/escalate`, { reason: "Broke the latch" })).body.severity).toBe("critical");
    expect((await call("POST", `/incidents/${id}/escalate`, { reason: "Even more" })).status).toBe(409);
    expect((await call("POST", `/incidents/${id}/status`, { status: "under_review" })).body.status).toBe("under_review");
    expect((await call("POST", `/incidents/${id}/status`, { status: "closed" })).body.status).toBe("closed");
    expect((await call("POST", `/incidents/${id}/status`, { status: "open" })).status).toBe(422);
    const reopened = await call("POST", `/incidents/${id}/status`, { status: "open", reason: "Came back at 2 am" });
    expect(reopened.body.status).toBe("open");
    const notes = await call("POST", `/incidents/${id}/notes`, { text: "Called the guard." });
    expect(notes.body.notes[0].text).toBe("Called the guard.");
    expect(notes.body.activity.map((a: { kind: string }) => a.kind)).toEqual([
      "note",
      "reopened",
      "status",
      "status",
      "escalated",
      "escalated",
      "created",
    ]);
    expect(notes.body.activity[1].text).toContain("Came back at 2 am");
  });

  it("filters by status and severity", async () => {
    const critical = (await call("GET", "/incidents?severity=critical")).body.items;
    expect(critical.length).toBeGreaterThan(0);
    expect(critical.every((i: { severity: string }) => i.severity === "critical")).toBe(true);
    const closed = (await call("GET", "/incidents?status=closed")).body.items;
    expect(closed.every((i: { status: string }) => i.status === "closed")).toBe(true);
  });
});

describe("mock notifications, analytics and system health", () => {
  it("tracks read / unread and saves settings per type and per camera", async () => {
    const list = (await call("GET", "/notifications")).body;
    expect(list.unread).toBe(6);
    const first = list.items[0];
    await call("POST", `/notifications/${first.id}/read`, { read: true });
    expect((await call("GET", "/notifications?unread=true")).body.total).toBe(5);
    await call("POST", "/notifications/read-all");
    expect((await call("GET", "/notifications")).body.unread).toBe(0);
    // The alert carries the real time of its event.
    const event = preview().events.find((e) => e.id === first.event_id)!;
    expect(first).toMatchObject({ occurred_at: new Date(event.occurred_at).toISOString(), simulated: false });
    const settings = (await call("GET", "/notification-settings")).body;
    expect(settings.cooldown_minutes).toBe(5);
    const saved = await call("PUT", "/notification-settings", { by_type: { ...settings.by_type, person: false }, by_camera: { cam_backyard: false } });
    expect(saved.body.by_type.person).toBe(false);
    expect(saved.body.by_camera.cam_backyard).toBe(false);
    expect((await call("PUT", "/notification-settings", { by_type: settings.by_type, by_camera: { cam_someone_else: false } })).status).toBe(422);
    // A removed camera is left out, so the page can still save what it got.
    expect((await call("DELETE", "/cameras/cam_backyard")).status).toBe(204);
    expect((await call("GET", "/notification-settings")).body.by_camera).toEqual({});
  });

  it("counts events by day, type, camera and review outcome (DR-02, DR-03)", async () => {
    const a = (await call("GET", "/analytics?days=7&time_zone=Asia/Karachi")).body;
    expect(a.days).toHaveLength(7);
    const dayTotal = a.days.reduce((s: number, d: { total: number }) => s + d.total, 0);
    expect(dayTotal).toBe(a.total);
    expect(a.review.confirmed + a.review.false_alarm + a.review.unreviewed).toBe(a.total);
    expect(a.by_camera.reduce((s: number, c: { count: number }) => s + c.count, 0)).toBe(a.total);
    const one = (await call("GET", "/analytics?days=30&camera_id=cam_backyard&time_zone=UTC")).body;
    expect(one.days).toHaveLength(30);
    expect(one.by_camera.map((c: { camera_id: string }) => c.camera_id)).toEqual(["cam_backyard"]);
  });

  it("needs a real time zone for analytics, and keeps the events of a removed camera", async () => {
    expect((await call("GET", "/analytics?days=7")).status).toBe(422);
    const bad = await call("GET", "/analytics?days=7&time_zone=Mars/Base");
    expect(bad.body.error.details.fields.time_zone).toMatch(/Unknown time zone/);
    const before = (await call("GET", "/analytics?days=30&time_zone=UTC")).body;
    await call("DELETE", "/cameras/cam_backyard");
    const after = (await call("GET", "/analytics?days=30&time_zone=UTC")).body;
    expect(after.total).toBe(before.total);
    expect(after.by_camera.find((c: { camera_name: string }) => c.camera_name === "Backyard").camera_id).toBeNull();
    expect((await call("GET", "/analytics?days=30&time_zone=UTC&camera_id=cam_backyard")).status).toBe(404);
  });

  it("shows system health to Administrators only (DR-04)", async () => {
    expect((await call("GET", "/admin/system-health")).status).toBe(403);
    const h = (await call("GET", "/admin/system-health", undefined, "usr_admin")).body;
    expect(h.machines.map((m: { software_version: string | null }) => m.software_version)).toEqual(["0.9.2", null]);
    expect(h.machines.map((m: { state: string }) => m.state)).toEqual(["healthy", "down"]);
    getDb().cameras[0].health = "auth_failed";
    const degraded = (await call("GET", "/admin/system-health", undefined, "usr_admin")).body;
    expect(degraded.machines[0]).toMatchObject({ state: "degraded", cameras_online: 1 });
  });
});
