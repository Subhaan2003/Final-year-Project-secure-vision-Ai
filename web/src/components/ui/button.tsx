import type { ButtonHTMLAttributes, Ref } from "react";
import { Spinner } from "./spinner";

type Variant = "primary" | "secondary" | "danger" | "danger-solid" | "ghost";

// DESIGN.md sections 5 and 6: every button is glass (blur, thin light edge,
// soft shadow). The primary keeps its brand colour as a strong tint so it still
// reads as the main action; danger is text + border, filled only in the
// confirm dialog. Hover changes apply only to enabled buttons.
const variants: Record<Variant, string> = {
  primary: "border border-[var(--glass-edge)] bg-primary/88 text-on-primary enabled:hover:bg-primary-hover disabled:opacity-50",
  secondary:
    "border border-border-input bg-surface/65 text-text enabled:hover:bg-surface-raised/90 disabled:text-text-subtle",
  danger: "border border-danger bg-surface/65 text-danger enabled:hover:bg-danger/12 disabled:opacity-50",
  "danger-solid":
    "border border-[var(--glass-edge)] bg-danger/90 text-on-primary enabled:hover:bg-danger disabled:opacity-50",
  ghost:
    "border border-transparent bg-surface/25 text-accent enabled:hover:border-[var(--glass-edge)] enabled:hover:bg-surface-raised/80 disabled:text-text-subtle",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
  fullWidth?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  variant = "primary",
  loading = false,
  fullWidth = false,
  disabled,
  className = "",
  children,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex min-h-9 items-center justify-center gap-2 rounded-[var(--radius-button)] px-4 py-2 glass-button text-sm font-medium disabled:cursor-not-allowed ${variants[variant]} ${fullWidth ? "w-full" : ""} ${className}`}
      {...props}
    >
      {loading && <Spinner className="size-4" />}
      {children}
    </button>
  );
}
