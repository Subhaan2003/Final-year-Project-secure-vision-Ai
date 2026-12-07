import { setupWorker } from "msw/browser";
import { setPersistence, type MockDb } from "./db";
import { handlers } from "./handlers";

const STORAGE_KEY = "sv-mock-db-v1";

// Keep mock data across page reloads (browser mock mode only).
setPersistence(
  () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as MockDb) : null;
    } catch {
      return null;
    }
  },
  (db) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch {
      // Storage full or blocked: the mock still works for this page load.
    }
  },
);

/** Browser mock API, started only when NEXT_PUBLIC_API_MODE=mock. */
export const worker = setupWorker(...handlers);
