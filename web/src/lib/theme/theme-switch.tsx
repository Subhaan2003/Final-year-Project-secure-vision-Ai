"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { applyTheme, readPreference, savePreference, type ThemePreference } from "./theme";

const options: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
];

/**
 * Light / Dark / System switch for the top bar (DESIGN.md section 1).
 * `surface` replaces the pill background and border (the sign-in pages use glass).
 */
export function ThemeSwitch({ surface = "border-border bg-surface" }: { surface?: string } = {}) {
  // Server render and first client render agree on "system"; the real
  // choice is read after mounting (the page itself is already themed by the head script).
  const [pref, setPref] = useState<ThemePreference>("system");

  useEffect(() => {
    const saved = readPreference();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync with localStorage after mount
    setPref(saved);
  }, []);

  // Follow the operating system while "System" is chosen.
  useEffect(() => {
    if (pref !== "system" || typeof matchMedia !== "function") return;
    const media = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [pref]);

  function choose(value: ThemePreference) {
    setPref(value);
    savePreference(value);
    applyTheme(value);
  }

  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className={`flex items-center gap-0.5 rounded-full border p-0.5 ${surface}`}
    >
      {options.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={pref === value}
          aria-label={`${label} theme`}
          title={`${label} theme`}
          onClick={() => choose(value)}
          className={`rounded-full p-1.5 ${
            pref === value ? "bg-primary text-on-primary" : "text-text-muted hover:text-text"
          }`}
        >
          <Icon className="size-4" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
