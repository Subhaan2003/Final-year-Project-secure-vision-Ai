import { act, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { server } from "@/mocks/node";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";

// Live mode: MSW stands in for the real backend and for the gate on the computer at home.
vi.mock("@/lib/config", async (original) => {
  const actual = await original<typeof import("@/lib/config")>();
  return { ...actual, config: { ...actual.config, apiMode: "live" } };
});

type Setup = { xhrSetup: (xhr: XMLHttpRequest, url: string) => void };
type Problem = { fatal: boolean; type: string; details: string };

/** jsdom cannot play video, so this stands in for hls.js and "plays" when a test says so. */
const players = vi.hoisted(() => ({ made: [] as FakeHls[], supported: true }));
class FakeHls {
  source = "";
  destroyed = false;
  onError?: (event: string, data: Problem) => void;
  constructor(public setup: Setup) {
    players.made.push(this);
  }
  loadSource = (url: string) => void (this.source = url);
  attachMedia = () => undefined;
  recoverMediaError = vi.fn();
  on = (_: string, listener: (event: string, data: Problem) => void) => void (this.onError = listener);
  destroy = () => void (this.destroyed = true);
}
vi.mock("hls.js", () => ({
  default: Object.assign(FakeHls, {
    isSupported: () => players.supported,
    Events: { ERROR: "hlsError" },
    ErrorTypes: { MEDIA_ERROR: "mediaError", NETWORK_ERROR: "networkError" },
    ErrorDetails: { MANIFEST_INCOMPATIBLE_CODECS_ERROR: "manifestIncompatibleCodecsError" },
  }),
}));

const { LiveView } = await import("./live-view");
const { ZonesScreen } = await import("@/features/preview/zones");
const { HEARTBEAT_MS, RECONNECT_GIVE_UP_MS } = await import("./stream-sources");
const { ASK_AGAIN_MS } = await import("./use-live-stream");

const GATEWAY = "https://home.example.ts.net/cameras/cam_front_gate";
/** What the gate answers; "unreachable": nothing at all. */
let gate: { status?: number; state?: string; code?: string } | "unreachable";
let tokens: (string | null)[]; // as the gate received them
let sessions: number;
let answer: () => object;

const session = (more: object = {}) => ({
  token: `token-${sessions}`,
  expires_in: 300,
  expires_at: new Date(Date.now() + 300_000).toISOString(),
  gateway_url: GATEWAY,
  protocol: "hls",
  problem: null,
  ...more,
});

const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const feed = () => document.querySelector<HTMLElement>("[data-feed-state]")!.dataset.feedState;
const shows = (state: string) => waitFor(() => expect(feed()).toBe(state));

/** The video moves on by a moment, with pictures of this size. */
function play(width = 1280, height = 720) {
  const video = document.querySelector("video")!;
  const time = video.currentTime + 1;
  for (const [name, value] of Object.entries({ readyState: 4, videoWidth: width, videoHeight: height, currentTime: time })) {
    Object.defineProperty(video, name, { value, configurable: true, writable: true });
  }
  act(() => {
    video.dispatchEvent(new Event("resize"));
    video.dispatchEvent(new Event("timeupdate"));
  });
}

async function watch() {
  nav.params = { id: "cam_front_gate" };
  return renderSignedIn("usr_ayesha", <LiveView />);
}

async function watchUntilLive() {
  const view = await watch();
  await waitFor(() => expect(players.made).toHaveLength(1));
  play();
  await shows("live");
  return view;
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  players.made.length = 0;
  players.supported = true;
  gate = { state: "live" };
  tokens = [];
  sessions = 0;
  answer = session;
  server.use(
    http.post("*/cameras/:id/stream-session", () => {
      sessions += 1;
      return HttpResponse.json(answer());
    }),
    http.get(`${GATEWAY}/session`, ({ request }) => {
      tokens.push(request.headers.get("Authorization"));
      if (gate === "unreachable") return HttpResponse.error();
      if (gate.code) return HttpResponse.json({ error: { code: gate.code, message: "-" } }, { status: gate.status });
      return HttpResponse.json({ state: gate.state });
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("live view in live mode", () => {
  it("plays the real video; the token is only ever sent in a header", async () => {
    await watchUntilLive();
    expect(screen.getByText("Live")).toBeInTheDocument();
    expect(screen.queryByText("Demo video")).not.toBeInTheDocument();
    const [player] = players.made;
    expect(player.source).toBe(`${GATEWAY}/video.m3u8`);
    const xhr = { open: vi.fn(), setRequestHeader: vi.fn() };
    player.setup.xhrSetup(xhr as unknown as XMLHttpRequest, `${GATEWAY}/piece.mp4`);
    expect(xhr.open).toHaveBeenCalledWith("GET", `${GATEWAY}/piece.mp4`, true);
    expect(xhr.setRequestHeader).toHaveBeenCalledWith("Authorization", "Bearer token-1");
  });

  it("renews the token without touching the video", async () => {
    await watchUntilLive();
    for (let i = 0; i < 136; i++) {
      play();
      await tick(HEARTBEAT_MS);
    }
    expect(sessions).toBe(2); // after 4 minutes and 30 seconds
    expect(tokens.at(-1)).toBe("Bearer token-2");
    expect(players.made).toHaveLength(1);
    expect(players.made[0].destroyed).toBe(false);
    const xhr = { open: vi.fn(), setRequestHeader: vi.fn() };
    players.made[0].setup.xhrSetup(xhr as unknown as XMLHttpRequest, "-");
    expect(xhr.setRequestHeader).toHaveBeenCalledWith("Authorization", "Bearer token-2");
    expect(feed()).toBe("live");
  });

  it("never plays the demo picture, also with an older backend", async () => {
    answer = () => session({ protocol: "mock", gateway_url: "/api/v1/gateway/test-pattern/cam_front_gate", problem: undefined });
    await watch();
    expect(await screen.findByText("Live video is not ready")).toBeInTheDocument();
    expect(screen.queryByText("Demo video")).not.toBeInTheDocument();
    expect(tokens).toEqual([]);
  });

  it.each([
    ["machine_offline", "The computer at home cannot be reached"],
    ["no_video_address", "Live video is not ready"],
  ])("says so without an address (%s), and starts by itself later", async (problem, title) => {
    answer = () => session({ token: "", gateway_url: "", problem });
    await watch();
    expect(await screen.findByText(title)).toBeInTheDocument();
    answer = session;
    await tick(ASK_AGAIN_MS);
    await waitFor(() => expect(players.made).toHaveLength(1));
    play();
    await shows("live");
  });

  it.each([
    [{ status: 503, code: "TOO_MANY_VIEWERS" }, "Too many viewers"],
    [{ status: 503, code: "TOO_MANY_CAMERAS" }, "Too many cameras at once"],
    [{ status: 403, code: "WRONG_ORIGIN" }, "Live video is not ready"],
    [{ state: "refused" }, "The camera sends no live video"],
    [{ state: "offline" }, "Camera offline"],
    [{ state: "error" }, "Feed unavailable"],
  ])("explains %o, and plays as soon as it is possible", async (first, title) => {
    gate = first;
    await watch();
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(players.made).toHaveLength(0);
    gate = { state: "live" };
    await tick(HEARTBEAT_MS);
    await waitFor(() => expect(players.made).toHaveLength(1));
  });

  it("privacy mode ends the video, and it can come back", async () => {
    await watchUntilLive();
    gate = { status: 403, code: "PRIVACY_MODE" };
    await tick(HEARTBEAT_MS);
    await shows("privacy");
    expect(players.made[0].destroyed).toBe(true);
    gate = { state: "live" };
    await tick(ASK_AGAIN_MS);
    await waitFor(() => expect(players.made).toHaveLength(2));
  });

  it("a token that is refused twice ends the video for good", async () => {
    await watchUntilLive();
    gate = { status: 401, code: "STREAM_TOKEN_INVALID" };
    await tick(HEARTBEAT_MS * 3);
    await shows("denied");
    expect(players.made[0].destroyed).toBe(true);
    expect(sessions).toBe(2);
    await tick(ASK_AGAIN_MS * 3);
    expect(sessions).toBe(2);
  });

  it("the computer at home goes off while somebody watches, and comes back", async () => {
    await watchUntilLive();
    gate = "unreachable";
    await tick(8000);
    await shows("reconnecting");
    await tick(RECONNECT_GIVE_UP_MS);
    expect(screen.getByText("The computer at home cannot be reached")).toBeInTheDocument();
    answer = () => session({ token: "", gateway_url: "", problem: "machine_offline" });
    await tick(ASK_AGAIN_MS);
    const asked = tokens.length;
    await tick(HEARTBEAT_MS * 2);
    expect(tokens).toHaveLength(asked); // the backend knows it, so the browser stops trying the address
    answer = session;
    gate = { state: "live" };
    await tick(ASK_AGAIN_MS);
    await waitFor(() => expect(players.made.at(-1)!.destroyed).toBe(false));
    play();
    await shows("live");
  });

  it("starts again when the picture stands still or the player gives up", async () => {
    await watchUntilLive();
    await tick(6000);
    await shows("reconnecting");
    await tick(10_000);
    await waitFor(() => expect(players.made).toHaveLength(2));
    play();
    await shows("live");
    players.made[1].onError!("hlsError", { fatal: true, type: "networkError", details: "fragLoadError" });
    await tick(HEARTBEAT_MS);
    await waitFor(() => expect(players.made).toHaveLength(3));
  });

  it("says when the browser cannot play it", async () => {
    players.supported = false;
    await watch();
    expect(await screen.findByText("This browser cannot play the video")).toBeInTheDocument();
  });

  it("goes on with its old token while only the backend is away", async () => {
    await watchUntilLive();
    server.use(http.post("*/cameras/:id/stream-session", () => HttpResponse.error()));
    for (let i = 0; i < 138; i++) {
      play();
      await tick(HEARTBEAT_MS);
    }
    expect(feed()).toBe("live");
    expect(players.made).toHaveLength(1);
  });

  it("zones follow the shape of the picture when a phone is turned", async () => {
    const { user } = await renderSignedIn("usr_ayesha", <ZonesScreen />);
    await user.selectOptions(await screen.findByLabelText("Camera"), "cam_front_gate");
    await user.click(screen.getByRole("tab", { name: "Live view with zones" }));
    await waitFor(() => expect(players.made).toHaveLength(1));
    expect(screen.queryByTestId("zone-overlay")).not.toBeInTheDocument(); // no zones without a picture
    play(1280, 720);
    expect(await screen.findByTestId("zone-overlay")).toHaveAttribute("viewBox", "0 0 1600 900");
    play(720, 1280);
    await waitFor(() => expect(screen.getByTestId("zone-overlay")).toHaveAttribute("viewBox", "0 0 900 1600"));
  });
});
