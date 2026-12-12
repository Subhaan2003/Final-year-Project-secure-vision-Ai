import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Button } from "./button";

describe("Button glass style (DESIGN.md 5)", () => {
  it.each(["primary", "secondary", "danger", "danger-solid", "ghost"] as const)(
    "%s is glass and keeps clear hover and disabled states",
    (variant) => {
      render(
        <Button variant={variant} disabled>
          Save
        </Button>,
      );
      const button = screen.getByRole("button", { name: "Save" });
      expect(button).toHaveClass("glass-button");
      expect(button).toBeDisabled();
      expect(button.className).toMatch(/disabled:/);
      // Hover styles apply only to enabled buttons.
      expect(button.className).not.toMatch(/(^|\s)hover:/);
      expect(button.className).toMatch(/enabled:hover:/);
    },
  );

  it("primary keeps the brand colour as a strong glass tint", () => {
    render(<Button>Sign in</Button>);
    expect(screen.getByRole("button", { name: "Sign in" }).className).toMatch(/bg-primary\/88 .*text-on-primary/);
  });
});
