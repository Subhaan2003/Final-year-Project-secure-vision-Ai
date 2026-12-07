import { clock, MINUTE } from "./clock";
import { getDb, type MockUser } from "./db";
import { apiError } from "./http";

/** Project rule (UP-08): 5 failed sign-ins lock the account for 15 minutes. */
export const MAX_FAILED_LOGINS = 5;
export const LOCK_DURATION_MS = 15 * MINUTE;

export function lockedResponse(user: MockUser): Response {
  return apiError(
    423,
    "ACCOUNT_LOCKED",
    "This account is temporarily locked after too many failed sign-in attempts.",
    { locked_until: new Date(user.locked_until!).toISOString() },
  );
}

/** Returns the 423 response if the account is locked right now. */
export function checkLocked(user: MockUser): Response | null {
  if (user.locked_until === null) return null;
  if (user.locked_until > clock.now()) return lockedResponse(user);
  // The lock has run out: start counting again.
  user.locked_until = null;
  user.failed_login_count = 0;
  return null;
}

/**
 * Counts a failed password or 2FA code. On the 5th failure the account is
 * locked, pending 2FA steps are cancelled, and the 423 response is returned.
 */
export function recordFailedLogin(user: MockUser): Response | null {
  user.failed_login_count += 1;
  if (user.failed_login_count < MAX_FAILED_LOGINS) return null;
  user.failed_login_count = 0;
  user.locked_until = clock.now() + LOCK_DURATION_MS;
  const db = getDb();
  db.mfaTokens = db.mfaTokens.filter((t) => t.user_id !== user.id);
  return lockedResponse(user);
}

export function recordSuccessfulLogin(user: MockUser): void {
  user.failed_login_count = 0;
  user.locked_until = null;
}
