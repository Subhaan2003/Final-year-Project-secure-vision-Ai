import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guards the design system: the palette is exactly the agreed one and the
 * colour pairs the components use meet WCAG AA.
 */
const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

function token(name: string): string {
  const m = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(`token --color-${name} missing`);
  return m[1].toLowerCase();
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe("design tokens", () => {
  it("use the agreed palette", () => {
    expect({
      canvas: token("canvas"),
      surface: token("surface"),
      raised: token("raised"),
      line: token("line"),
      ink: token("ink"),
      muted: token("muted"),
      accent: token("accent"),
      "accent-hover": token("accent-hover"),
      warning: token("warning"),
      danger: token("danger"),
      success: token("success"),
      offline: token("offline"),
    }).toEqual({
      canvas: "#0f1419",
      surface: "#182028",
      raised: "#212b35",
      line: "#2c3843",
      ink: "#e6eaed",
      muted: "#9aa6b1",
      accent: "#14958f",
      "accent-hover": "#17a9a2",
      warning: "#e0a33b",
      danger: "#d2504a",
      success: "#3fa66a",
      offline: "#6b7783",
    });
  });

  it("contain no purple, violet, indigo or pink hues", () => {
    for (const [, hex] of css.matchAll(/--color-[\w-]+:\s*(#[0-9a-fA-F]{6})/g)) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max - min < 30) continue; // greys
      let hue = 0;
      if (max === r) hue = ((g - b) / (max - min)) * 60;
      else if (max === g) hue = (2 + (b - r) / (max - min)) * 60;
      else hue = (4 + (r - g) / (max - min)) * 60;
      hue = (hue + 360) % 360;
      expect(hue > 230 && hue < 345, `${hex} has hue ${hue.toFixed(0)}`).toBe(false);
    }
  });

  it.each([
    ["ink", "canvas"],
    ["ink", "surface"],
    ["ink", "raised"],
    ["muted", "canvas"],
    ["muted", "surface"],
    ["muted", "raised"],
    ["link", "canvas"],
    ["link", "surface"],
    ["link", "raised"],
    ["accent-ink", "accent"],
    ["accent-ink", "accent-hover"],
    ["warning", "surface"],
    ["success", "surface"],
  ])("text %s on %s meets AA (4.5:1)", (fg, bg) => {
    expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ["control", "surface"],
    ["control", "raised"],
    ["danger", "surface"],
    ["offline", "surface"],
    ["link", "surface"],
  ])("UI element %s on %s meets 3:1", (fg, bg) => {
    expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(3);
  });
});
