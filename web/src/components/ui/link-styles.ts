/**
 * Links styled as buttons (for navigation, where <a> is the right element).
 * Same glass look as <Button> (DESIGN.md 5), so every button looks alike.
 */
const base =
  "glass-button inline-flex min-h-9 items-center justify-center gap-2 rounded-[var(--radius-button)] px-4 py-2 text-sm font-medium";
export const primaryLink = `${base} border border-[var(--glass-edge)] bg-primary/88 text-on-primary hover:bg-primary-hover`;
export const secondaryLink = `${base} border border-border-input bg-surface/65 text-text hover:bg-surface-raised/90`;
/** Inline text link (accent colour). */
export const textLink = "font-medium text-accent underline-offset-2 hover:underline";
