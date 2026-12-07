import { http, HttpResponse } from "msw";
import { apiUrl } from "@/lib/config";
import type { Camera } from "@/lib/api/types";
import { newCameraSchema } from "@/lib/validation/camera";
import { fieldErrors } from "@/lib/validation/fields";
import { clock } from "../clock";
import { getDb, newId, saveDb, type MockCamera, type MockUser } from "../db";
import { authenticate, notFound, readJson, validationError } from "../http";
import { findOwnProperty } from "./properties";

/**
 * Public view of a camera. Never includes rtsp_url, username or password.
 * A pending connection test resolves once the simulated on-premises machine
 * has "reported back".
 */
export function toCamera(c: MockCamera): Camera {
  const property = getDb().properties.find((p) => p.id === c.property_id);
  const t = c.last_test;
  const done = t !== null && clock.now() >= t.completes_at;
  return {
    id: c.id,
    property_id: c.property_id,
    property_name: property?.name ?? "",
    name: c.name,
    has_credentials: Boolean(c.rtsp_url && c.username && c.password),
    last_test: t && {
      status: done ? t.outcome : "pending",
      message: done ? t.message : "Waiting for the on-premises machine to test the camera…",
      requested_at: new Date(t.requested_at).toISOString(),
      completed_at: done ? new Date(t.completes_at).toISOString() : null,
    },
    created_at: new Date(c.created_at).toISOString(),
    updated_at: new Date(c.updated_at).toISOString(),
  };
}

export function findOwnCamera(owner: MockUser, id: unknown): MockCamera | undefined {
  return getDb().cameras.find((c) => c.id === id && c.owner_id === owner.id);
}

export const choosePropertyError = { property_id: "Choose one of your properties." };

export const cameraHandlers = [
  http.get(apiUrl("/cameras"), ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const propertyId = new URL(request.url).searchParams.get("property_id");
    const items = getDb()
      .cameras.filter((c) => c.owner_id === owner.id)
      .filter((c) => !propertyId || c.property_id === propertyId)
      .sort((a, b) => a.created_at - b.created_at || a.name.localeCompare(b.name))
      .map(toCamera);
    return HttpResponse.json<{ items: Camera[] }>({ items });
  }),

  http.post(apiUrl("/cameras"), async ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const parsed = newCameraSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(fieldErrors(parsed.error));
    if (!findOwnProperty(owner, parsed.data.property_id)) return validationError(choosePropertyError);

    const now = clock.now();
    const camera: MockCamera = {
      id: newId("cam"),
      owner_id: owner.id,
      ...parsed.data,
      last_test: null,
      created_at: now,
      updated_at: now,
    };
    getDb().cameras.push(camera);
    saveDb();
    return HttpResponse.json<Camera>(toCamera(camera), { status: 201 });
  }),

  http.get(apiUrl("/cameras/:id"), ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const camera = findOwnCamera(owner, params.id);
    return camera ? HttpResponse.json<Camera>(toCamera(camera)) : notFound();
  }),
];
