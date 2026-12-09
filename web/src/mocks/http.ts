import { HttpResponse } from "msw";
import type { Role, TokenResponse } from "@/lib/api/types";
import { clock, DAY, MINUTE } from "./clock";
import { getDb, newToken, saveDb, type MockUser } from "./db";

export const ACCESS_TOKEN_TTL_MS = 15 * MINUTE;
export const REFRESH_TOKEN_TTL_MS = 7 * DAY;
export const REFRESH_COOKIE = "sv_refresh";

export function apiError(
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): Response {
  return HttpResponse.json({ error: { code, message, ...(details ? { details } : {}) } }, { status });
}

export const notFound = () => apiError(404, "NOT_FOUND", "Not found.");

/** Validation error in the shape the backend will use (field -> message). */
export function validationError(fields: Record<string, string>): Response {
  return apiError(422, "VALIDATION_ERROR", "Some fields are invalid.", { fields });
}

export async function readJson<T>(request: Request): Promise<Partial<T>> {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? (body as Partial<T>) : {};
  } catch {
    return {};
  }
}

/**
 * Resolves the signed-in user from the Bearer token. Returns an error
 * response when the token is missing/expired, the account is not active,
 * or the user's role is not allowed.
 */
export function authenticate(request: Request, role?: Role): MockUser | Response {
  const header = request.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const db = getDb();
  const session = db.accessTokens.find((s) => s.token === token);
  if (!session || session.expires_at <= clock.now()) {
    return apiError(401, "UNAUTHORIZED", "Your session has expired. Please sign in again.");
  }
  const user = db.users.find((u) => u.id === session.user_id);
  if (!user || user.status !== "active") {
    return apiError(401, "UNAUTHORIZED", "Your session has expired. Please sign in again.");
  }
  if (role && user.role !== role) {
    return apiError(403, "FORBIDDEN", "You do not have permission to do this.");
  }
  return user;
}

export function issueAccessToken(user: MockUser): TokenResponse {
  const token = newToken();
  getDb().accessTokens.push({
    token,
    user_id: user.id,
    expires_at: clock.now() + ACCESS_TOKEN_TTL_MS,
  });
  return { access_token: token, token_type: "bearer", expires_in: ACCESS_TOKEN_TTL_MS / 1000 };
}

/** Creates a refresh session and returns the Set-Cookie header for it. */
export function issueRefreshCookie(user: MockUser): string {
  const token = newToken();
  getDb().refreshSessions.push({
    token,
    user_id: user.id,
    expires_at: clock.now() + REFRESH_TOKEN_TTL_MS,
  });
  saveDb();
  // The real backend also sets HttpOnly and Secure. MSW cannot mock HttpOnly
  // cookies in the browser, so the mock leaves those flags off.
  return `${REFRESH_COOKIE}=${token}; Path=/; SameSite=Lax; Max-Age=${REFRESH_TOKEN_TTL_MS / 1000}`;
}

export const clearRefreshCookie = `${REFRESH_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0`;

/** Signs the user out everywhere (password change/reset, deactivation). */
export function revokeAllSessions(
  userId: string,
  keep: { accessToken?: string; refreshToken?: string } = {},
): void {
  const db = getDb();
  db.accessTokens = db.accessTokens.filter(
    (s) => s.user_id !== userId || s.token === keep.accessToken,
  );
  db.refreshSessions = db.refreshSessions.filter(
    (s) => s.user_id !== userId || s.token === keep.refreshToken,
  );
  db.mfaTokens = db.mfaTokens.filter((s) => s.user_id !== userId);
  // Live-view tokens end with the sessions (LM-04).
  db.streamTokens = db.streamTokens.filter((t) => t.user_id !== userId);
}
