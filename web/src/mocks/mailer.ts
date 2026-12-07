import { clock, MINUTE } from "./clock";
import { getDb, newId, newToken, type MockUser } from "./db";

/** Reset and set-password links expire after 15 minutes (project rule). */
export const PASSWORD_LINK_TTL_MS = 15 * MINUTE;

function webOrigin(): string {
  return typeof location !== "undefined" && location.origin !== "null"
    ? location.origin
    : "http://localhost:3000";
}

/**
 * Creates a single-use password link and "sends" it by capturing the email.
 * Any older unused link for the same user stops working.
 */
export function sendPasswordLink(user: MockUser, purpose: "reset" | "set"): void {
  const db = getDb();
  db.passwordTokens = db.passwordTokens.filter((t) => t.user_id !== user.id || t.used);
  const token = newToken();
  db.passwordTokens.push({
    token,
    user_id: user.id,
    purpose,
    expires_at: clock.now() + PASSWORD_LINK_TTL_MS,
    used: false,
  });
  const path = purpose === "set" ? "/set-password" : "/reset-password";
  const link = `${webOrigin()}${path}?token=${token}`;
  db.emails.unshift({
    id: newId("eml"),
    to: user.email,
    subject:
      purpose === "set"
        ? "Set your Secure Vision AI password"
        : "Reset your Secure Vision AI password",
    body:
      purpose === "set"
        ? `Hello ${user.full_name},\n\nAn administrator created a Secure Vision AI account for you. Use the link below to set your password. The link works once and expires in 15 minutes.`
        : `Hello ${user.full_name},\n\nWe received a request to reset your password. Use the link below to choose a new one. The link works once and expires in 15 minutes. If you did not ask for this, you can ignore this email.`,
    link,
    sent_at: clock.now(),
  });
}
