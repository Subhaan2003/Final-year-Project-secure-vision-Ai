import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { getDb } from "@/mocks/db";
import { setHealth } from "@/mocks/handlers/cameras";
import { addTestCameras } from "@/test/cameras";
import { renderSignedIn } from "@/test/render";
import { LiveMonitoring } from "./live-monitoring";

const feeds = () => screen.queryAllByRole("figure");
const feed = (name: string) => screen.getByRole("figure", { name: `Live feed: ${name}` });
const cam = (id: string) => getDb().cameras.find((c) => c.id === id)!;

describe("live grid (LM-02)", () => {
  it("shows up to 4 feeds in 2x2 and pages through the rest", async () => {
    addTestCameras(4); // 6 cameras in total
    const { user } = await renderSignedIn("usr_ayesha", <LiveMonitoring />);
    await waitFor(() => expect(feeds()).toHaveLength(4));
    expect(screen.getByText("Showing 1–4 of 6 cameras")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(feeds()).toHaveLength(2));
    expect(screen.getByText("Showing 5–6 of 6 cameras")).toBeInTheDocument();
  });

  it("1x1 shows a single feed", async () => {
    const { user } = await renderSignedIn("usr_ayesha", <LiveMonitoring />);
    await waitFor(() => expect(feeds()).toHaveLength(2));
    await user.selectOptions(screen.getByLabelText("Layout"), "1x1");
    await waitFor(() => expect(feeds()).toHaveLength(1));
    expect(screen.getByText("Showing 1–1 of 2 cameras")).toBeInTheDocument();
  });

  it("filters by tab and property", async () => {
    setHealth(cam("cam_backyard"), "no_response");
    const { user } = await renderSignedIn("usr_ayesha", <LiveMonitoring />);
    await waitFor(() => expect(feeds()).toHaveLength(2));
    await user.click(screen.getByRole("tab", { name: "Online (1)" }));
    await waitFor(() => expect(feeds()).toHaveLength(1));
    expect(feed("Front gate")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "All cameras (2)" }));
    await user.selectOptions(screen.getByLabelText("Property"), "prp_ayesha_parents");
    expect(await screen.findByText("No cameras yet")).toBeInTheDocument();
  });
});

describe("feed problems stay contained (LM-05)", () => {
  it("an offline and a failed feed show clear messages while the other feed plays", async () => {
    addTestCameras(1);
    setHealth(cam("cam_backyard"), "no_response");
    setHealth(cam("cam_test_1"), "auth_failed");
    await renderSignedIn("usr_ayesha", <LiveMonitoring />);
    await waitFor(() => expect(within(feed("Front gate")).getByText("Live")).toBeInTheDocument());
    expect(within(feed("Backyard")).getByText("Camera offline")).toBeInTheDocument();
    expect(within(feed("Test cam 1")).getByText("Feed unavailable")).toBeInTheDocument();
    expect(feed("Front gate")).toHaveAttribute("data-feed-state", "live");
  });

  it("privacy-mode cameras never play in the grid", async () => {
    cam("cam_backyard").privacy_mode = true;
    await renderSignedIn("usr_ayesha", <LiveMonitoring />);
    await waitFor(() => expect(within(feed("Backyard")).getByText("Privacy mode is on")).toBeInTheDocument());
    expect(feed("Backyard")).toHaveAttribute("data-feed-state", "privacy");
  });
});
