"use client";

import { CircleAlert } from "lucide-react";
import {
  useId,
  useState,
  type InputHTMLAttributes,
  type Ref,
  type SelectHTMLAttributes,
} from "react";

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
  ref?: Ref<HTMLInputElement>;
}

// Inputs are solid (no glass), outlined in --color-border-input (at least 3:1, DESIGN.md 2.1).
export const inputClass =
  "block min-h-10 w-full rounded-[var(--radius-control)] border bg-surface-raised px-3 py-2 text-sm text-text placeholder:text-text-subtle focus:border-focus-ring focus:outline-2 focus:outline-offset-2 focus:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-70";

function FieldError({ id, message }: { id: string; message: string }) {
  return (
    <p id={id} className="mt-1 flex items-start gap-1 text-xs text-danger">
      <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
      {message}
    </p>
  );
}

export function TextField({ label, error, hint, id, className = "", ref, ...props }: TextFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const describedBy = [error && `${inputId}-error`, hint && `${inputId}-hint`]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={className}>
      <label htmlFor={inputId} className="mb-1 block text-sm font-medium text-text">
        {label}
      </label>
      <input
        id={inputId}
        ref={ref}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={`${inputClass} ${error ? "border-danger" : "border-border-input"}`}
        {...props}
      />
      {hint && !error && (
        <p id={`${inputId}-hint`} className="mt-1 text-xs text-text-muted">
          {hint}
        </p>
      )}
      {error && <FieldError id={`${inputId}-error`} message={error} />}
    </div>
  );
}

/** Password input with a show/hide toggle. */
export function PasswordField(props: Omit<TextFieldProps, "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <TextField {...props} type={visible ? "text" : "password"} className={`[&_input]:pr-16 ${props.className ?? ""}`} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute top-7 right-1.5 rounded-[var(--radius-button)] px-2 py-1.5 text-xs font-medium text-accent hover:bg-surface"
        aria-label={visible ? `Hide ${props.label.toLowerCase()}` : `Show ${props.label.toLowerCase()}`}
      >
        {visible ? "Hide" : "Show"}
      </button>
    </div>
  );
}

export interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  error?: string;
  ref?: Ref<HTMLSelectElement>;
}

export function SelectField({ label, error, id, className = "", children, ref, ...props }: SelectFieldProps) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <div className={className}>
      <label htmlFor={selectId} className="mb-1 block text-sm font-medium text-text">
        {label}
      </label>
      <select
        id={selectId}
        ref={ref}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${selectId}-error` : undefined}
        className={`${inputClass} ${error ? "border-danger" : "border-border-input"}`}
        {...props}
      >
        {children}
      </select>
      {error && <FieldError id={`${selectId}-error`} message={error} />}
    </div>
  );
}
