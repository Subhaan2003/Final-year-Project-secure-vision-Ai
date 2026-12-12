import { render, screen } from "@testing-library/react";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LOGIN_BACKGROUND, loginBackgroundExists } from "@/lib/login-background";
import { setUrl } from "@/test/navigation";
import { AuthShell } from "./auth-shell";

function shell(loginBackground: string | null) {
  const { container } = render(
    <AuthShell loginBackground={loginBackground}>
      <p>form</p>
    </AuthShell>,
  );
  return container.firstElementChild as HTMLElement;
}

describe("login background", () => {
  it("covers the login page with the picture under a dark overlay, with a glass card", () => {
    setUrl("/login");
    const root = shell(LOGIN_BACKGROUND);
    expect(root).toHaveClass("login-backdrop");
    expect(root.style.getPropertyValue("--login-image")).toBe('url("/images/login-background.jpg")');
    expect(screen.getByText("form").parentElement).toHaveClass("glass-strong");
  });

  it("is used on the login page only", () => {
    setUrl("/forgot-password");
    const root = shell(LOGIN_BACKGROUND);
    expect(root).not.toHaveClass("login-backdrop");
    expect(root.style.getPropertyValue("--login-image")).toBe("");
  });

  it("falls back to the normal background when the picture is missing", () => {
    setUrl("/login");
    const root = shell(null);
    expect(root).not.toHaveClass("login-backdrop");
    expect(screen.getByText("form").parentElement).toHaveClass("bg-surface");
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
