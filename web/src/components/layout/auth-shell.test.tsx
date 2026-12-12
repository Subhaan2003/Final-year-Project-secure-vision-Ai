import { render, screen } from "@testing-library/react";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LOGIN_BACKGROUND, loginBackgroundExists } from "@/lib/login-background";
import { AuthShell } from "./auth-shell";

function shell(loginBackground: string | null) {
  const { container } = render(
    <AuthShell loginBackground={loginBackground}>
      <p>form</p>
    </AuthShell>,
  );
  return container.firstElementChild as HTMLElement;
}

describe("sign-in pages", () => {
  it("cover the screen with the picture under a dark overlay, with the dark glass card", () => {
    const root = shell(LOGIN_BACKGROUND);
    expect(root).toHaveClass("auth-dark", "login-backdrop");
    expect(root.style.getPropertyValue("--login-image")).toBe('url("/images/login-background.jpg")');
    expect(screen.getByText("form").parentElement).toHaveClass("auth-card");
  });

  it("keep the dark glass look but no picture when the file is missing", () => {
    const root = shell(null);
    expect(root).toHaveClass("auth-dark");
    expect(root).not.toHaveClass("login-backdrop");
    expect(root.style.getPropertyValue("--login-image")).toBe("");
    expect(screen.getByText("form").parentElement).toHaveClass("auth-card");
  });

  it("have no theme switch (always dark) and no divider line", () => {
    const root = shell(LOGIN_BACKGROUND);
    expect(screen.queryByRole("radiogroup", { name: "Theme" })).not.toBeInTheDocument();
    expect(root.querySelector("section")?.className).not.toMatch(/border/);
    expect(screen.getByText("Intelligence. With oversight.")).toHaveClass("glass-pill");
  });

  it("checks the one picture file in public/images", () => {
    const publicDir = mkdtempSync(path.join(tmpdir(), "sv-public-"));
    expect(loginBackgroundExists(publicDir)).toBe(false);
    mkdirSync(path.join(publicDir, "images"));
    writeFileSync(path.join(publicDir, "images", "login-background.jpg"), "jpg");
    expect(loginBackgroundExists(publicDir)).toBe(true);
    // The real placeholder ships with the app.
    expect(loginBackgroundExists()).toBe(true);
  });
});
