import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { formatDateTime } from "@/lib/format";
import { RelativeTime } from "./relative-time";

describe("RelativeTime (DESIGN.md 7.5)", () => {
  it("shows relative time with the exact time in a tooltip", () => {
    const iso = new Date(Date.now() - 2 * 60_000).toISOString();
    render(<RelativeTime iso={iso} />);
    const el = screen.getByText("2 minutes ago");
    expect(el.tagName).toBe("TIME");
    expect(el).toHaveAttribute("dateTime", iso);
    expect(el).toHaveAttribute("title", formatDateTime(iso));
  });
});
