"use client";

import { useId } from "react";

/**
 * Accessible on/off switch (role="switch"). The state is shown by knob
 * position and the "On"/"Off" text, never by colour alone.
 */
export function Switch({
  label,
  description,
  checked,
  disabled,
  onChange,
  hint,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 py-4">
      <div className="min-w-0">
        <p id={`${id}-label`} className="text-sm font-medium text-text">
          {label}
        </p>
        {description && (
          <p id={`${id}-desc`} className="mt-1 text-xs text-text-muted">
            {description}
          </p>
        )}
        {hint && <p className="mt-1 text-xs text-warning">{hint}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-desc` : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className="flex shrink-0 items-center gap-2 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span className="w-7 text-right text-xs text-text-muted">{checked ? "On" : "Off"}</span>
        <span
          className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-colors ${
            checked ? "border-primary bg-primary" : "border-border-strong bg-surface-sunken"
          }`}
        >
          <span
            className={`inline-block size-4 rounded-full shadow-sm transition-transform ${checked ? "bg-on-primary" : "bg-text-muted"} ${
              checked ? "translate-x-6" : "translate-x-1"
            }`}
          />
        </span>
      </button>
    </div>
  );
}
