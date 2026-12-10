import { getResponse } from "msw";
import { setPersistence, type MockDb, type MockUser } from "@/mocks/db";
import { previewHandlers } from "@/mocks/handlers/preview";
import { demoAccessToken, mirrorRealAccount } from "@/mocks/preview/live-mirror";
import { getMe } from "./endpoints/auth";
import { camerasApi } from "./endpoints/cameras";
import { ApiError } from "./errors";

/**
 * PROTOTYPE, live mode only (NEXT_PUBLIC_API_MODE=live). The preview pages
 * (Sprints 3–6) have no backend endpoints yet. Their requests are answered
 * here, inside the browser, by the same handlers the mock mode uses. They
 * never go over the network, so the real backend is not called for
 * endpoints it does not have.
 *
 * The only real calls are GET /me and GET /cameras (both exist), so the
 * preview shows the signed-in user's name and REAL camera names.
 */

// Kept for this browser tab only (sessionStorage), so reviews and incidents
// made in the preview survive a reload but not closing the tab.
const STORAGE_KEY = "sv-preview-live-v1";
if (typeof window !== "undefined") {
  setPersistence(
    () => {
      try {
        const raw = sessionStorage.getItem(STORAGE_KEY);
        return raw ? (JSON.parse(raw) as MockDb) : null;
      } catch {
        return null;
      }
    },
    (db) => {
      try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(db));
      } catch {
        // Storage full or blocked: the preview still works for this page load.
      }
    },
  );
}

/** How long one read of /me and /cameras is reused (pages make several preview requests at once). */
const SYNC_MS = 10_000;
let sync: { at: number; demo: Promise<MockUser> } | null = null;

async function readRealAccount(): Promise<MockUser> {
  const me = await getMe();
  const cameras = me.user.role === "Homeowner" ? await camerasApi.list(undefined) : null;
  return mirrorRealAccount(me.user, cameras);
}

function demoUser(): Promise<MockUser> {
  if (!sync || Date.now() - sync.at > SYNC_MS) {
    const demo = readRealAccount();
    sync = { at: Date.now(), demo };
    demo.catch(() => {
      sync = null;
    });
  }
  return sync.demo;
}

function errorResponse(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** fetch() for the preview pages in live mode: answered in the browser, never sent. */
export async function previewFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  let demo: MockUser;
  try {
    demo = await demoUser();
  } catch (error) {
    if (error instanceof ApiError) return errorResponse(error.status, error.code, error.message);
    return errorResponse(503, "NETWORK_ERROR", "Could not reach the server. Please try again.");
  }
  const request = new Request(input, init);
  const headers = new Headers(request.headers);
  headers.set("Authorization", `Bearer ${demoAccessToken(demo)}`);
  const response = await getResponse(previewHandlers, new Request(request, { headers }));
  return response ?? errorResponse(404, "NOT_FOUND", "Not found.");
}

/** Test helper: forget the cached account read. */
export function resetPreviewSync(): void {
  sync = null;
}
