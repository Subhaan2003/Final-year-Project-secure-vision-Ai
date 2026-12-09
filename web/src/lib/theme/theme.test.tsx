import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEME_STORAGE_KEY, themeScript } from "./theme";
import { ThemeSwitch } from "./theme-switch";

function mockSystemDark(dark: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: dark && query.includes("dark"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

describe("theme (DESIGN.md section 1)", () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("the head script follows the system setting by default (no flash)", () => {
    mockSystemDark(true);
    new Function(themeScript)();
    expect(document.documentElement.dataset.theme).toBe("dark");
    mockSystemDark(false);
    new Function(themeScript)();
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("the head script applies a saved choice over the system setting", () => {
    mockSystemDark(true);
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    new Function(themeScript)();
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("the switch offers Light / Dark / System, applies and remembers the choice", async () => {
    mockSystemDark(false);
    const user = userEvent.setup();
    render(<ThemeSwitch />);
    expect(screen.getByRole("radio", { name: "System theme" })).toHaveAttribute("aria-checked", "true");

    await user.click(screen.getByRole("radio", { name: "Dark theme" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(screen.getByRole("radio", { name: "Dark theme" })).toHaveAttribute("aria-checked", "true");

    await user.click(screen.getByRole("radio", { name: "System theme" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it("restores a saved choice after a reload", () => {
    mockSystemDark(false);
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    render(<ThemeSwitch />);
    expect(screen.getByRole("radio", { name: "Dark theme" })).toHaveAttribute("aria-checked", "true");
  });
});
