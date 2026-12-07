/** Links styled as buttons (for navigation, where <a> is the right element). */
const base =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-[var(--radius-button)] px-4 py-2 text-sm font-medium transition-colors";
export const primaryLink = `${base} bg-accent text-accent-ink hover:bg-accent-hover`;
export const secondaryLink = `${base} border border-control bg-raised text-ink hover:border-muted`;
/** Inline text link. */
export const textLink = "font-medium text-link underline-offset-2 hover:underline";
