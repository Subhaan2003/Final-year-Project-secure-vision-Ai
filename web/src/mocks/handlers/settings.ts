import { http, HttpResponse } from "msw";
import { apiUrl } from "@/lib/config";
import type { PlatformSettings } from "@/lib/api/types";
import { fieldErrors } from "@/lib/validation/fields";
import { settingsSchema } from "@/lib/validation/settings";
import { addAudit, diff } from "../audit";
import { clock } from "../clock";
import { getDb, saveDb } from "../db";
import { authenticate, readJson, validationError } from "../http";

function toSettings(): PlatformSettings {
  const db = getDb();
  const s = db.settings;
  return {
    retention_days: s.retention_days,
    session_idle_timeout_minutes: s.session_idle_timeout_minutes,
    alert_cooldown_minutes: s.alert_cooldown_minutes,
    updated_at: new Date(s.updated_at).toISOString(),
    updated_by_name: db.users.find((u) => u.id === s.updated_by)?.full_name ?? null,
  };
}

export const settingsHandlers = [
  http.get(apiUrl("/admin/settings"), ({ request }) => {
    const admin = authenticate(request, "Administrator");
    if (admin instanceof Response) return admin;
    return HttpResponse.json<PlatformSettings>(toSettings());
  }),

  http.patch(apiUrl("/admin/settings"), async ({ request }) => {
    const admin = authenticate(request, "Administrator");
    if (admin instanceof Response) return admin;
    const parsed = settingsSchema.partial().strict().safeParse(await readJson(request));
    if (!parsed.success) return validationError(fieldErrors(parsed.error));

    const settings = getDb().settings;
    const changes = diff(settings, parsed.data);
    if (Object.keys(changes).length > 0) {
      Object.assign(settings, parsed.data, { updated_at: clock.now(), updated_by: admin.id });
      addAudit(admin, "settings.updated", { type: "settings", id: null, label: "Platform settings" }, changes);
      saveDb();
    }
    return HttpResponse.json<PlatformSettings>(toSettings());
  }),
];
