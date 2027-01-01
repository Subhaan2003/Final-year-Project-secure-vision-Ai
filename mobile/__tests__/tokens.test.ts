import { readFileSync } from "node:fs";
import { join } from "node:path";
import { colors, fontSize, type ColorTokens } from "@/theme/tokens";

/**
 * Guards docs/design/DESIGN.md for the mobile app: every semantic colour in the
 * table of section 2 has the same value here, and the pairs the screens use
 * meet WCAG AA in both themes.
 */
const design = readFileSync(join(__dirname, "../../docs/design/DESIGN.md"), "utf8");

const camel = (token: string) => token.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

function designRows(): [keyof ColorTokens, string, string][] {
  const rows = [...design.matchAll(/^\| `--color-([a-z-]+)` \| `([^`]+)` \| `([^`]+)` \|/gm)];
  return rows.map((m) => [camel(m[1]) as keyof ColorTokens, m[2], m[3]]);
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
  it("reads every colour row of DESIGN.md", () => {
    expect(designRows().length).toBeGreaterThanOrEqual(21);
  });

  it.each(designRows())("%s matches DESIGN.md in both themes", (token, light, dark) => {
    expect(colors.light[token].toLowerCase()).toBe(light.toLowerCase());
    expect(colors.dark[token].toLowerCase()).toBe(dark.toLowerCase());
  });

  it.each(["light", "dark"] as const)("%s text pairs meet WCAG AA", (scheme) => {
    const c = colors[scheme];
    for (const surface of [c.bg, c.surface, c.surfaceRaised]) {
      expect(contrast(c.text, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c.textMuted, surface)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(c.onPrimary, c.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c.borderInput, c.surfaceRaised)).toBeGreaterThanOrEqual(3);
  });

  it("dark surfaces get lighter as they rise", () => {
    expect(luminance(colors.dark.surfaceRaised)).toBeGreaterThan(luminance(colors.dark.surface));
    expect(luminance(colors.dark.surface)).toBeGreaterThan(luminance(colors.dark.bg));
  });

  it("never uses text smaller than 12", () => {
    expect(Math.min(...Object.values(fontSize))).toBe(12);
  });
});
