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
    expect(screen.getByText("AI-powered home security")).toHaveClass("glass-pill");
  });

  it("show the badge, the two-line heading and the two-line paragraph", () => {
    shell(LOGIN_BACKGROUND);
    expect(screen.getByText("AI-powered home security")).toHaveClass("uppercase");
    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading.innerHTML).toMatch(/See what matters\.\s*<br>\s*Act when it counts\./);
    const paragraph = screen.getByText(/Monitoring for the places that matter\./);
    expect(paragraph.innerHTML).toMatch(
      /Monitoring for the places that matter\.\s*<br>\s*You review the signals\. You make the decisions\./,
    );
  });

  it("have no numbered list on the left side", () => {
    const root = shell(LOGIN_BACKGROUND);
    expect(root.querySelector("section ol, section ul")).toBeNull();
    expect(screen.queryByText(/Connect compatible IP/)).not.toBeInTheDocument();
  });

  it("keep the left-side text no wider than the panel", () => {
    shell(LOGIN_BACKGROUND);
    const block = screen.getByRole("heading", { level: 2 }).parentElement as HTMLElement;
    expect(block).toHaveClass("w-full", "max-w-md", "min-w-0", "break-words");
    expect(block.closest("section")).toHaveClass("min-w-0");
    expect(screen.getByText("AI-powered home security")).toHaveClass("max-w-full");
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
