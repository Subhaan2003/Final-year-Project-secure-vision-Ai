import type { Camera, User } from "@/lib/api/types";
import { assignScenes, setSceneHint } from "@/lib/preview-scene";
import { clock, MINUTE } from "../clock";
import { getDb, saveDb, type CameraHealth, type MockCamera, type MockUser } from "../db";
import { issueAccessToken } from "../http";

/**
 * PROTOTYPE, live mode only. The preview pages (Sprints 3–6) have no backend
 * yet, so their data stays in the browser. To keep the demo consistent, the
 * signed-in user's REAL account is mirrored into that browser data:
 * - the preview runs as a demo user with the same role and full name;
 * - for a Homeowner, the demo user's cameras become the real cameras
 *   (ids, names, properties, AI switches, privacy mode, status).
 * Only names and switches come from the backend: never RTSP URLs or
 * credentials (the API does not return them).
 */
export const DEMO_USER_ID = { Administrator: "usr_admin", Homeowner: "usr_ayesha" } as const;

function healthOf(camera: Camera): CameraHealth {
  if (camera.status === "online") return "ok";
  return camera.error_reason === "wrong_password" ? "auth_failed" : "no_response";
}

function toMockCamera(camera: Camera, ownerId: string, scene: MockCamera["scene"]): MockCamera {
  const updated = Date.parse(camera.updated_at);
  return {
    id: camera.id,
    owner_id: ownerId,
    property_id: camera.property_id,
    name: camera.name,
    location_label: camera.location_label,
    ai_features: { ...camera.ai_features },
    privacy_mode: camera.privacy_mode,
    // Never known to the browser; the preview handlers do not use them.
    rtsp_url: "",
    username: "",
    password: "",
    health: healthOf(camera),
    health_changed_at: camera.last_seen_at ? Date.parse(camera.last_seen_at) : updated,
    sim_override: null,
    interrupted_until: null,
    last_test: null,
    connection_change: null,
    scene,
    created_at: Date.parse(camera.created_at),
    updated_at: updated,
  };
}

/**
 * Updates the browser preview data from the real account and returns the
 * demo user the preview requests run as. `cameras` is null for an
 * Administrator (they have no cameras).
 */
export function mirrorRealAccount(user: User, cameras: Camera[] | null): MockUser {
  const db = getDb();
  const demo = db.users.find((u) => u.id === DEMO_USER_ID[user.role]);
  if (!demo) throw new Error("The preview demo user is missing.");
  demo.full_name = user.full_name;
  demo.status = "active";

  if (cameras) {
    const scenes = assignScenes(cameras);
    for (const [id, scene] of scenes) setSceneHint(id, scene);

    // Real properties (name only) so events show the right home.
    for (const camera of cameras) {
      const existing = db.properties.find((p) => p.id === camera.property_id);
      if (existing) existing.name = camera.property_name;
      else {
        const now = clock.now();
        db.properties.push({
          id: camera.property_id,
          owner_id: demo.id,
          name: camera.property_name,
          address: "",
          city: "",
          created_at: now,
          updated_at: now,
        });
      }
    }
    db.cameras = [
      ...db.cameras.filter((c) => c.owner_id !== demo.id),
      ...cameras.map((c) => toMockCamera(c, demo.id, scenes.get(c.id))),
    ];

    // Events, zones and alerts are generated from the cameras: make them
    // again only when the cameras themselves change (not on every status change).
    const fingerprint = JSON.stringify(
      cameras.map((c) => [c.id, c.name, c.property_name, c.ai_features]).sort(),
    );
    if (db.live_cameras !== fingerprint) {
      db.preview = undefined;
      db.live_cameras = fingerprint;
    }
  }
  saveDb();
  return demo;
}

/** A valid mock access token for the demo user (reused while it has over a minute left). */
export function demoAccessToken(demo: MockUser): string {
  const session = getDb().accessTokens.find((t) => t.user_id === demo.id && t.expires_at > clock.now() + MINUTE);
  return session ? session.token : issueAccessToken(demo).access_token;
}
