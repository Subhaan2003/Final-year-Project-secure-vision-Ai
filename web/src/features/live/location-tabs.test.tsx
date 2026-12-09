import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { addTestCameras } from "@/test/cameras";
import { renderSignedIn } from "@/test/render";
import { LiveMonitoring } from "./live-monitoring";

const feeds = () => screen.queryAllByRole("figure");

describe("live monitoring by location (DESIGN.md 7.1, CM-07)", () => {
  it("adds location tabs built from the cameras' labels", async () => {
    addTestCameras(1, { location_label: "Gate", name: "Side gate" });
    const { user } = await renderSignedIn("usr_ayesha", <LiveMonitoring />);
    await waitFor(() => expect(feeds()).toHaveLength(3));
    const tabs = screen.getByRole("tablist", { name: "Location" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["All locations", "Gate", "Lawn"]);

    await user.click(within(tabs).getByRole("tab", { name: "Gate" }));
    await waitFor(() => expect(feeds()).toHaveLength(2));
    expect(screen.getByRole("figure", { name: "Live feed: Front gate" })).toBeInTheDocument();
    expect(screen.getByRole("figure", { name: "Live feed: Side gate" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "All cameras (2)" })).toHaveAttribute("aria-selected", "true");
  });

  it("each tile offers full screen and camera details", async () => {
    await renderSignedIn("usr_ayesha", <LiveMonitoring />);
    const tile = await screen.findByRole("figure", { name: "Live feed: Front gate" });
    expect(within(tile).getByRole("link", { name: "Open camera details: Front gate" })).toHaveAttribute(
      "href",
      "/homeowner/cameras/cam_front_gate",
    );
    expect(within(tile).getByRole("button", { name: "Full screen: Front gate" })).toBeInTheDocument();
  });
});
