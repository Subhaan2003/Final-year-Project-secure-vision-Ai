/** Links styled as buttons (for navigation, where <a> is the right element). */
const base =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-[var(--radius-button)] px-4 py-2 text-sm font-medium transition-colors";
export const primaryLink = `${base} bg-primary text-on-primary hover:bg-primary-hover`;
export const secondaryLink = `${base} border border-border-input bg-surface text-text hover:bg-surface-raised`;
/** Inline text link (accent colour). */
export const textLink = "font-medium text-accent underline-offset-2 hover:underline";
