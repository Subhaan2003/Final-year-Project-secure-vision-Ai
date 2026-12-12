import { config } from "@/lib/config";

/**
 * In mock mode the browser must not send API requests before the Mock
 * Service Worker is running, or they would go to the real network. Pages
 * still render straight away; only requests wait. On the server and in
 * live mode the API is ready immediately.
 */
let markReady: () => void = () => undefined;
const waitInBrowser = config.apiMode === "mock" && typeof window !== "undefined";
const ready: Promise<void> = waitInBrowser
  ? new Promise<void>((resolve) => {
      markReady = resolve;
    })
  : Promise.resolve();

export function whenApiReady(): Promise<void> {
  return ready;
}

/** Called once the mock worker has started (or failed, so requests fail visibly). */
export function markApiReady(): void {
  markReady();
}

/** fetch() that waits for the mock worker in mock mode. */
export async function readyFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  await ready;
  return fetch(input, init);
}
