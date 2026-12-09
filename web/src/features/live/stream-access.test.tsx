import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiUrl } from "@/lib/config";
import { clock, MINUTE } from "@/mocks/clock";
import { getDb } from "@/mocks/db";
import { issueAccessToken, revokeAllSessions } from "@/mocks/http";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { LiveView } from "./live-view";
import { HEARTBEAT_MS } from "./stream-sources";

const user = (id: string) => getDb().users.find((u) => u.id === id)!;

async function session(cameraId: string, userId: string | null) {
  const headers: Record<string, string> = {};
  if (userId) headers.Authorization = `Bearer ${issueAccessToken(user(userId)).access_token}`;
  const res = await fetch(apiUrl(`/cameras/${cameraId}/stream-session`), { method: "POST", headers });
  return { status: res.status, body: await res.json() };
}

async function openFeed(cameraId: string, token: string | null) {
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  return (await fetch(apiUrl(`/__mock/gateway/${cameraId}/session`), { headers })).status;
}

describe("stream access control (LM-04)", () => {
  it("no valid authorization: no stream session", async () => {
    expect((await session("cam_front_gate", null)).status).toBe(401);
  });

  it("a Homeowner cannot open a camera of another Homeowner's property", async () => {
    // cam_front_gate belongs to Ayesha's "Home"; Bilal owns a different property.
    const res = await session("cam_front_gate", "usr_bilal");
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain("token");
  });

  it("Administrators cannot open feeds", async () => {
    expect((await session("cam_front_gate", "usr_admin")).status).toBe(403);
  });

  it("the gateway refuses missing, made-up and other-camera tokens", async () => {
    const { body } = await session("cam_front_gate", "usr_ayesha");
    expect(await openFeed("cam_front_gate", null)).toBe(401);
    expect(await openFeed("cam_front_gate", "made-up-token")).toBe(401);
    expect(await openFeed("cam_backyard", body.token)).toBe(401);
    expect(await openFeed("cam_front_gate", body.token)).toBe(200);
  });

  it("tokens expire after 5 minutes", async () => {
    const { body } = await session("cam_front_gate", "usr_ayesha");
    clock.advance(5 * MINUTE - 1000);
    expect(await openFeed("cam_front_gate", body.token)).toBe(200);
    clock.advance(1000);
    expect(await openFeed("cam_front_gate", body.token)).toBe(401);
  });

  it("tokens stop working when privacy mode is turned on or the user is signed out everywhere", async () => {
    const first = await session("cam_front_gate", "usr_ayesha");
    getDb().cameras.find((c) => c.id === "cam_front_gate")!.privacy_mode = true;
    expect(await openFeed("cam_front_gate", first.body.token)).toBe(403);
    getDb().cameras.find((c) => c.id === "cam_front_gate")!.privacy_mode = false;

    const second = await session("cam_backyard", "usr_ayesha");
    revokeAllSessions("usr_ayesha");
    expect(await openFeed("cam_backyard", second.body.token)).toBe(401);
  });
});

describe("player and tokens (LM-04)", () => {
  afterEach(() => vi.useRealTimers());

  it("renews an expired token without interrupting the user", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    nav.params = { id: "cam_front_gate" };
    await renderSignedIn("usr_ayesha", <LiveView />);
    expect(await screen.findByText("Live")).toBeInTheDocument();
    const before = getDb().streamTokens.length;

    clock.advance(5 * MINUTE); // the token expires at the gateway
    await act(async () => vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 2));
    await waitFor(() => expect(getDb().streamTokens.filter((t) => t.expires_at > clock.now()).length).toBe(1));
    expect(getDb().streamTokens.length).toBeGreaterThan(before - 1);
    expect(screen.getByText("Live")).toBeInTheDocument();
    expect(screen.queryByText("Not allowed")).not.toBeInTheDocument();
  });

  it("shows 'Not allowed' when the gateway keeps refusing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    nav.params = { id: "cam_front_gate" };
    await renderSignedIn("usr_ayesha", <LiveView />);
    expect(await screen.findByText("Live")).toBeInTheDocument();
    // Ownership changes behind the player's back: every new token is refused too.
    getDb().cameras.find((c) => c.id === "cam_front_gate")!.owner_id = "usr_bilal";
    await act(async () => vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 3));
    expect(await screen.findByText("Not allowed")).toBeInTheDocument();
  });
});
