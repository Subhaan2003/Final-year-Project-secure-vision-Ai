import { act, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { LiveView } from "./live-view";

/** jsdom has no Fullscreen API, so stand in for the browser's. */
function fakeFullscreen() {
  const fs: { element: Element | null } = { element: null };
  Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => fs.element });
  const fire = () => document.dispatchEvent(new Event("fullscreenchange"));
  HTMLElement.prototype.requestFullscreen = vi.fn(function (this: HTMLElement) {
    fs.element = this;
    fire();
    return Promise.resolve();
  });
  document.exitFullscreen = vi.fn(() => {
    fs.element = null;
    fire();
    return Promise.resolve();
  });
  /** What the browser does when the user presses Esc. */
  return { pressEsc: () => act(() => void document.exitFullscreen()) };
}

describe("full screen (LM-07)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("opens the feed full screen and Esc returns to the normal view", async () => {
    const { pressEsc } = fakeFullscreen();
    nav.params = { id: "cam_front_gate" };
    const { user } = await renderSignedIn("usr_ayesha", <LiveView />);
    await user.click(await screen.findByRole("button", { name: "Full screen: Front gate" }));
    expect(HTMLElement.prototype.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(document.fullscreenElement).toBe(screen.getByRole("figure", { name: "Live feed: Front gate" }));
    expect(screen.getByRole("button", { name: "Exit full screen: Front gate" })).toBeInTheDocument();

    pressEsc();
    expect(document.fullscreenElement).toBeNull();
    expect(screen.getByRole("button", { name: "Full screen: Front gate" })).toBeInTheDocument();
  });

  it("the exit button also leaves full screen", async () => {
    fakeFullscreen();
    nav.params = { id: "cam_front_gate" };
    const { user } = await renderSignedIn("usr_ayesha", <LiveView />);
    await user.click(await screen.findByRole("button", { name: "Full screen: Front gate" }));
    await user.click(screen.getByRole("button", { name: "Exit full screen: Front gate" }));
    expect(document.exitFullscreen).toHaveBeenCalled();
    expect(document.fullscreenElement).toBeNull();
  });
});
