import { HEARTBEAT_MS, RECONNECT_GIVE_UP_MS, watchFeed, type FeedState } from "@/features/live/feed-watch";
import type { GatewayCheck } from "@/lib/api/live";
import type { StreamSession } from "@/lib/api/types";

const session: StreamSession = {
  token: "t",
  expires_in: 300,
  expires_at: new Date(Date.now() + 300_000).toISOString(),
  gateway_url: "/api/v1/gateway/test-pattern/cam",
  protocol: "mock",
};

/** A gateway whose next answer the test sets, and a clock the test moves. */
function setup(first: GatewayCheck) {
  let answer = first;
  let now = 0;
  const states: FeedState[] = [];
  const events = { onState: (s: FeedState) => states.push(s), onUnauthorized: jest.fn(), onPrivacy: jest.fn() };
  const handle = watchFeed(session, events, { check: async () => answer, now: () => now });
  return {
    states,
    events,
    handle,
    answer: (next: GatewayCheck) => {
      answer = next;
    },
    /** Moves time on by `ms` and lets the heartbeat run. */
    tick: async (ms: number) => {
      now += ms;
      await jest.advanceTimersByTimeAsync(ms);
    },
  };
}

const live: GatewayCheck = { kind: "state", state: "live" };

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it("goes live and checks the gateway every 2 seconds", async () => {
  const check = jest.fn(async () => live);
  const handle = watchFeed(session, { onState: jest.fn(), onUnauthorized: jest.fn(), onPrivacy: jest.fn() }, {
    check,
    now: () => 0,
  });
  await jest.advanceTimersByTimeAsync(HEARTBEAT_MS * 3);
  expect(check).toHaveBeenCalledTimes(4);
  handle.stop();
  await jest.advanceTimersByTimeAsync(HEARTBEAT_MS * 3);
  expect(check).toHaveBeenCalledTimes(4);
});

it("shows offline and error feeds as the gateway reports them (LM-05)", async () => {
  const t = setup({ kind: "state", state: "offline" });
  await t.tick(0);
  t.answer({ kind: "state", state: "error" });
  await t.tick(HEARTBEAT_MS);
  expect(t.states).toEqual(["offline", "error"]);
  t.handle.stop();
});

it("reconnects by itself after a short drop-out (LM-08)", async () => {
  const t = setup(live);
  await t.tick(0);
  t.answer({ kind: "lost" });
  await t.tick(HEARTBEAT_MS);
  expect(t.states.at(-1)).toBe("reconnecting");
  t.answer(live);
  await t.tick(HEARTBEAT_MS);
  expect(t.states).toEqual(["live", "reconnecting", "live"]);
  t.handle.stop();
});

it("says feed unavailable after 30 seconds without the feed, and still retries", async () => {
  const t = setup(live);
  await t.tick(0);
  t.answer({ kind: "lost" });
  for (let waited = 0; waited <= RECONNECT_GIVE_UP_MS; waited += HEARTBEAT_MS) await t.tick(HEARTBEAT_MS);
  expect(t.states.at(-1)).toBe("error");
  t.answer(live);
  await t.tick(HEARTBEAT_MS);
  expect(t.states.at(-1)).toBe("live");
  t.handle.stop();
});

it("shows an error, not reconnecting, if the feed never started", async () => {
  const t = setup({ kind: "lost" });
  await t.tick(0);
  expect(t.states).toEqual(["error"]);
  t.handle.stop();
});

it("reports a refused token and privacy mode", async () => {
  const t = setup(live);
  await t.tick(0);
  t.answer({ kind: "unauthorized" });
  await t.tick(HEARTBEAT_MS);
  expect(t.events.onUnauthorized).toHaveBeenCalled();
  t.answer({ kind: "privacy" });
  await t.tick(HEARTBEAT_MS);
  expect(t.states.at(-1)).toBe("privacy");
  expect(t.events.onPrivacy).toHaveBeenCalled();
  t.handle.stop();
});
