import { http, HttpResponse } from "msw";
import { apiUrl } from "@/lib/config";
import type { AuditEntry, Homeowner, Page } from "@/lib/api/types";
import { fieldErrors } from "@/lib/validation/fields";
import { homeownerSchema } from "@/lib/validation/homeowner";
import { addAudit, diff } from "../audit";
import { clock } from "../clock";
import { findUserByEmail, getDb, newId, saveDb, toHomeowner, type MockUser } from "../db";
import { apiError, authenticate, notFound, readJson, revokeAllSessions, validationError } from "../http";
import { sendPasswordLink } from "../mailer";

export const PAGE_SIZE = 20;

function paginate<T>(items: T[], pageParam: string | null): Page<T> {
  const page = Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1);
  return {
    items: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    total: items.length,
    page,
    page_size: PAGE_SIZE,
  };
}

function findHomeowner(id: unknown): MockUser | undefined {
  return getDb().users.find((u) => u.id === id && u.role === "Homeowner");
}

const emailTaken = () =>
  apiError(409, "EMAIL_TAKEN", "An account with this email already exists.", {
    fields: { email: "An account with this email already exists." },
  });

const target = (u: MockUser) => ({ type: "user" as const, id: u.id, label: `${u.full_name} (${u.email})` });

export const homeownerHandlers = [
  http.get(apiUrl("/admin/homeowners"), ({ request }) => {
    const admin = authenticate(request, "Administrator");
    if (admin instanceof Response) return admin;
    const url = new URL(request.url);
    const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();
    const status = url.searchParams.get("status");
    const items = getDb()
      .users.filter((u) => u.role === "Homeowner")
      .filter((u) => !status || u.status === status)
      .filter(
        (u) =>
          !search ||
          [u.full_name, u.email, u.phone].some((v) => v.toLowerCase().includes(search)),
      )
      .sort((a, b) => b.created_at - a.created_at || a.full_name.localeCompare(b.full_name))
      .map(toHomeowner);
    return HttpResponse.json<Page<Homeowner>>(paginate(items, url.searchParams.get("page")));
  }),

  http.post(apiUrl("/admin/homeowners"), async ({ request }) => {
    const admin = authenticate(request, "Administrator");
    if (admin instanceof Response) return admin;
    const parsed = homeownerSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(fieldErrors(parsed.error));
    if (findUserByEmail(parsed.data.email)) return emailTaken();

    const user: MockUser = {
      id: newId("usr"),
      role: "Homeowner",
      ...parsed.data,
      status: "invited",
      password: null,
      failed_login_count: 0,
      locked_until: null,
      totp_enabled: false,
      totp_secret: null,
      totp_pending_secret: null,
      preferences: { live_layout: "2x2" },
      created_at: clock.now(),
    };
    getDb().users.push(user);
    sendPasswordLink(user, "set");
    addAudit(admin, "homeowner.created", target(user), { ...parsed.data });
    saveDb();
    return HttpResponse.json<Homeowner>(toHomeowner(user), { status: 201 });
  }),

  http.get(apiUrl("/admin/homeowners/:id"), ({ request, params }) => {
    const admin = authenticate(request, "Administrator");
    if (admin instanceof Response) return admin;
    const user = findHomeowner(params.id);
    return user ? HttpResponse.json<Homeowner>(toHomeowner(user)) : notFound();
  }),

  http.patch(apiUrl("/admin/homeowners/:id"), async ({ request, params }) => {
    const admin = authenticate(request, "Administrator");
    if (admin instanceof Response) return admin;
    const user = findHomeowner(params.id);
    if (!user) return notFound();
    const parsed = homeownerSchema.partial().safeParse(await readJson(request));
    if (!parsed.success) return validationError(fieldErrors(parsed.error));
    const changes = parsed.data;
    if (changes.email && changes.email !== user.email) {
      const other = findUserByEmail(changes.email);
      if (other && other.id !== user.id) return emailTaken();
    }
    const details = diff(user, changes);
    if (Object.keys(details).length > 0) {
      Object.assign(user, changes);
      addAudit(admin, "homeowner.updated", target(user), details);
      saveDb();
    }
    return HttpResponse.json<Homeowner>(toHomeowner(user));
  }),

  http.post(apiUrl("/admin/homeowners/:id/deactivate"), ({ request, params }) => {
    const admin = authenticate(request, "Administrator");
    if (admin instanceof Response) return admin;
    const user = findHomeowner(params.id);
    if (!user) return notFound();
    if (user.status === "deactivated") {
      return apiError(409, "CONFLICT", "This account is already deactivated.");
    }
    user.status = "deactivated";
    revokeAllSessions(user.id);
    // Outstanding set/reset links stop working too.
    getDb().passwordTokens = getDb().passwordTokens.filter((t) => t.user_id !== user.id);
    addAudit(admin, "homeowner.deactivated", target(user));
    saveDb();
    return HttpResponse.json<Homeowner>(toHomeowner(user));
  }),

  http.post(apiUrl("/admin/homeowners/:id/reactivate"), ({ request, params }) => {
    const admin = authenticate(request, "Administrator");
    if (admin instanceof Response) return admin;
    const user = findHomeowner(params.id);
    if (!user) return notFound();
    if (user.status !== "deactivated") {
      return apiError(409, "CONFLICT", "This account is not deactivated.");
    }
    // Back to active, or to invited if they never set a password.
    user.status = user.password ? "active" : "invited";
    user.failed_login_count = 0;
    user.locked_until = null;
    addAudit(admin, "homeowner.reactivated", target(user));
    saveDb();
    return HttpResponse.json<Homeowner>(toHomeowner(user));
  }),

  http.post(apiUrl("/admin/homeowners/:id/reset-2fa"), ({ request, params }) => {
    const admin = authenticate(request, "Administrator");
    if (admin instanceof Response) return admin;
    const user = findHomeowner(params.id);
    if (!user) return notFound();
    if (!user.totp_enabled) {
      return apiError(409, "CONFLICT", "Two-factor authentication is already off for this account.");
    }
    // Recovery for a lost phone (UP-10): the Homeowner signs in with their
    // password only, and can set up 2FA again from their account.
    user.totp_enabled = false;
    user.totp_secret = null;
    user.totp_pending_secret = null;
    getDb().mfaTokens = getDb().mfaTokens.filter((t) => t.user_id !== user.id);
    addAudit(admin, "homeowner.2fa_reset", target(user));
    saveDb();
    return HttpResponse.json<Homeowner>(toHomeowner(user));
  }),

  http.post(apiUrl("/admin/homeowners/:id/send-password-link"), ({ request, params }) => {
    const admin = authenticate(request, "Administrator");
    if (admin instanceof Response) return admin;
    const user = findHomeowner(params.id);
    if (!user) return notFound();
    if (user.status !== "invited") {
      return apiError(
        409,
        "CONFLICT",
        "This Homeowner has already set a password. They can use “Forgot password”.",
      );
    }
    sendPasswordLink(user, "set");
    addAudit(admin, "homeowner.password_link_sent", target(user));
    saveDb();
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(apiUrl("/admin/audit-log"), ({ request }) => {
    const admin = authenticate(request, "Administrator");
    if (admin instanceof Response) return admin;
    const url = new URL(request.url);
    const targetId = url.searchParams.get("target_id");
    const items = getDb().audit.filter((e) => !targetId || e.target_id === targetId);
    return HttpResponse.json<Page<AuditEntry>>(paginate(items, url.searchParams.get("page")));
  }),
];
