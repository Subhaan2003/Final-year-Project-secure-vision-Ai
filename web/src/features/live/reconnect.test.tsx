import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiUrl } from "@/lib/config";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { LiveView } from "./live-view";
import { HEARTBEAT_MS, RECONNECT_GIVE_UP_MS } from "./stream-sources";

const interrupt = (seconds: number) =>
  fetch(apiUrl("/__mock/cameras/cam_front_gate/interrupt"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seconds }),
  });

// Fake timers also move Date.now(), which the mock gateway's clock is based on,
// so only the timers need advancing.
const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

const player = () => screen.getByRole("figure", { name: "Live feed: Front gate" });

describe("automatic reconnection (LM-08)", () => {
  afterEach(() => vi.useRealTimers());

  it("shows Reconnecting on a short interruption and resumes without a refresh", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    nav.params = { id: "cam_front_gate" };
    await renderSignedIn("usr_ayesha", <LiveView />);
    await waitFor(() => expect(player()).toHaveAttribute("data-feed-state", "live"));

    await interrupt(6);
    await tick(HEARTBEAT_MS);
    await waitFor(() => expect(player()).toHaveAttribute("data-feed-state", "reconnecting"));
    expect(within(player()).getByText("Reconnecting…")).toBeInTheDocument();

    await tick(6000);
    await waitFor(() => expect(player()).toHaveAttribute("data-feed-state", "live"));
    expect(within(player()).getByText("Live")).toBeInTheDocument();
  });

  it("a long outage becomes 'Feed unavailable' but still recovers by itself", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    nav.params = { id: "cam_front_gate" };
    await renderSignedIn("usr_ayesha", <LiveView />);
    await waitFor(() => expect(player()).toHaveAttribute("data-feed-state", "live"));

    await interrupt(40);
    await tick(HEARTBEAT_MS);
    await waitFor(() => expect(player()).toHaveAttribute("data-feed-state", "reconnecting"));
    await tick(RECONNECT_GIVE_UP_MS + HEARTBEAT_MS);
    await waitFor(() => expect(player()).toHaveAttribute("data-feed-state", "error"));
    expect(within(player()).getByText("Feed unavailable")).toBeInTheDocument();

    await tick(12_000);
    await waitFor(() => expect(player()).toHaveAttribute("data-feed-state", "live"));
  });
});
