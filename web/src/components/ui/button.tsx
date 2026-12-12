import type { ButtonHTMLAttributes, Ref } from "react";
import { Spinner } from "./spinner";

type Variant = "primary" | "secondary" | "danger" | "danger-solid" | "ghost";

// DESIGN.md section 6: danger is text + border; filled only in the confirm dialog.
const variants: Record<Variant, string> = {
  primary: "bg-primary text-on-primary hover:bg-primary-hover disabled:opacity-50",
  secondary: "border border-border-input bg-surface text-text hover:bg-surface-raised disabled:text-text-subtle",
  danger: "border border-danger bg-surface text-danger hover:bg-danger/10 disabled:opacity-50",
  "danger-solid": "bg-danger text-on-primary hover:opacity-90 disabled:opacity-50",
  ghost: "text-accent hover:bg-surface-raised disabled:text-text-subtle",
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
      className={`inline-flex min-h-9 items-center justify-center gap-2 rounded-[var(--radius-button)] px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed ${variants[variant]} ${fullWidth ? "w-full" : ""} ${className}`}
      {...props}
    >
      {loading && <Spinner className="size-4" />}
      {children}
    </button>
  );
}
