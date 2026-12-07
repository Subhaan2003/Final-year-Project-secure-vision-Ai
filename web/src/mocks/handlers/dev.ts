import { http, HttpResponse } from "msw";
import { apiUrl } from "@/lib/config";
import { getDb, resetDb, type MockEmail } from "../db";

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
];
