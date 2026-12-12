import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guards docs/design/DESIGN.md: the semantic tokens have exactly the agreed
 * values in both themes, no forbidden hues, and the pairs the components use
 * meet WCAG AA in BOTH themes.
 */
const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

const primitives = Object.fromEntries(
  [...css.matchAll(/--([a-z]+-\d+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1], m[2].toLowerCase()]),
);

function block(selector: RegExp): string {
  const m = css.match(selector);
  if (!m) throw new Error(`block ${selector} missing`);
  return m[1];
}
const lightBlock = block(/@theme \{([\s\S]*?)\n\}/);
// The dark block also covers .auth-dark: the sign-in pages always use the dark tokens.
const darkBlock = block(/:root\[data-theme="dark"\],\n\.auth-dark \{([\s\S]*?)\n\}/);

function tokens(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of source.matchAll(/--color-([a-z-]+):\s*var\(--([a-z]+-\d+)\)/g)) out[m[1]] = primitives[m[2]];
  return out;
}
const light = tokens(lightBlock);
const dark = { ...light, ...tokens(darkBlock) };

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** A status colour at `pct` over a surface (badge background). */
function tint(hex: string, over: string, pct: number): string {
  const c = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [a, b] = [c(hex), c(over)];
  return `#${a.map((v, i) => Math.round(v * pct + b[i] * (1 - pct)).toString(16).padStart(2, "0")).join("")}`;
}

const expected = {
  light: {
    bg: "#f4f5f7", surface: "#ffffff", "surface-raised": "#f9fafb", "surface-sunken": "#eceef1",
    border: "#e3e6ea", "border-input": "#8a929c", "border-strong": "#cdd2d8", text: "#111418", "text-muted": "#5e6670",
    "text-subtle": "#8a929c", primary: "#111418", "primary-hover": "#2a2f36", "on-primary": "#ffffff",
    accent: "#0f766e", "focus-ring": "#0f766e", success: "#15803d", warning: "#b45309",
    danger: "#b91c1c", neutral: "#6b7280",
  },
  dark: {
    bg: "#0b0c0e", surface: "#141518", "surface-raised": "#1c1d21", "surface-sunken": "#08090a",
    border: "#26282d", "border-input": "#6e747c", "border-strong": "#383b42", text: "#edeef0", "text-muted": "#9ba1a9",
    "text-subtle": "#6e747c", primary: "#edeef0", "primary-hover": "#ffffff", "on-primary": "#0b0c0e",
    accent: "#2dd4bf", "focus-ring": "#2dd4bf", success: "#4ade80", warning: "#fbbf24",
    danger: "#f87171", neutral: "#9ca3af",
  },
};

describe("DESIGN.md tokens", () => {
  it.each([
    ["light", light],
    ["dark", dark],
  ] as const)("%s theme has exactly the agreed values", (name, t) => {
    for (const [key, value] of Object.entries(expected[name])) {
      expect(t[key], `${name} --color-${key}`).toBe(value);
    }
  });

  it("dark surfaces get lighter as they rise", () => {
    expect(luminance(dark["surface-raised"])).toBeGreaterThan(luminance(dark.surface));
    expect(luminance(dark.surface)).toBeGreaterThan(luminance(dark.bg));
  });

  it("contain no purple, violet, indigo or pink hues", () => {
    for (const hex of Object.values(primitives)) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max - min < 30) continue; // greys
      let hue = max === r ? ((g - b) / (max - min)) * 60 : max === g ? (2 + (b - r) / (max - min)) * 60 : (4 + (r - g) / (max - min)) * 60;
      hue = (hue + 360) % 360;
      expect(hue > 230 && hue < 345, `${hex} has hue ${hue.toFixed(0)}`).toBe(false);
    }
  });
});

describe.each([
  ["light", light],
  ["dark", dark],
] as const)("contrast in the %s theme (WCAG AA)", (name, t) => {
  it.each([
    ["text", "bg"],
    ["text", "surface"],
    ["text", "surface-raised"],
    ["text", "surface-sunken"],
    ["text-muted", "bg"],
    ["text-muted", "surface"],
    ["text-muted", "surface-raised"],
    ["accent", "surface"],
    ["accent", "bg"],
    ["on-primary", "primary"],
    ["on-primary", "primary-hover"],
    ["danger", "surface"],
    ["danger", "surface-raised"],
  ])("text %s on %s is at least 4.5:1", (fg, bg) => {
    expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["success", "warning", "danger", "neutral"])("status %s icons/dots on surface are at least 3:1", (s) => {
    expect(contrast(t[s], t.surface)).toBeGreaterThanOrEqual(3);
  });

  it("input outlines are at least 3:1 against the surfaces inputs sit on", () => {
    for (const bg of ["surface", "surface-raised"]) {
      expect(contrast(t["border-input"], t[bg]), `border-input on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("focus ring is visible (3:1) on every surface", () => {
    for (const bg of ["bg", "surface", "surface-raised"]) {
      expect(contrast(t["focus-ring"], t[bg])).toBeGreaterThanOrEqual(3);
    }
  });

  it("badge text is readable on its 12% tint", () => {
    // Light mode uses --color-text on the tint; dark mode uses the status colour.
    for (const s of ["success", "warning", "danger", "neutral", "accent"]) {
      const bg = tint(t[s], t.surface, 0.12);
      const fg = name === "light" ? t.text : t[s];
      expect(contrast(fg, bg), `${s} badge`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
