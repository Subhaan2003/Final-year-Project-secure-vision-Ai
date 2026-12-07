/**
 * Returns `next` only if it is a same-site path (e.g. "/admin/settings").
 * Blocks open redirects such as "//evil.test" or "https://evil.test".
 */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return null;
  }
  return next;
}
