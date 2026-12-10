import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { clock } from "@/mocks/clock";
import { getDb } from "@/mocks/db";
import { issueAccessToken } from "@/mocks/http";
import { server } from "@/mocks/node";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { LiveView } from "./live-view";

const cam = (id = "cam_front_gate") => getDb().cameras.find((c) => c.id === id)!;

async function session(id: string, userId = "usr_ayesha") {
  const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === userId)!);
  const res = await fetch(apiUrl(`/cameras/${id}/stream-session`), {
    method: "POST",
    headers: { Authorization: `Bearer ${access_token}` },
  });
  const text = await res.text();
  return { status: res.status, text, body: JSON.parse(text) };
}

describe("stream session API (LM-01, mock)", () => {
  it("returns only a 5-minute token and the gateway URL — never the RTSP URL or credentials", async () => {
    const res = await session("cam_front_gate");
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(["expires_at", "expires_in", "gateway_url", "protocol", "token"]);
    expect(res.body.expires_in).toBe(300);
    expect(Math.abs(Date.parse(res.body.expires_at) - (clock.now() + 300_000))).toBeLessThan(1000);
    expect(res.text).not.toMatch(/rtsps?:\/\//);
    for (const secret of ["192.168.1.20", "viewer", "cam-pass-1"]) expect(res.text).not.toContain(secret);
  });

  it("the gateway opens the feed with that token", async () => {
    const { body } = await session("cam_front_gate");
    const feed = await fetch(`${body.gateway_url}/session`, { headers: { Authorization: `Bearer ${body.token}` } });
    expect(feed.status).toBe(200);
    expect(await feed.json()).toEqual({ state: "live" });
  });

  it("refuses privacy-mode cameras", async () => {
    cam().privacy_mode = true;
    const res = await session("cam_front_gate");
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("PRIVACY_MODE");
  });
});

describe("live view page (LM-01)", () => {
  it("plays the feed; the browser never receives the RTSP URL or credentials", async () => {
    const seen: string[] = [];
    server.events.on("response:mocked", async ({ response }) => {
      seen.push(await response.clone().text());
    });
    nav.params = { id: "cam_front_gate" };
    const { container } = await renderSignedIn("usr_ayesha", <LiveView />);
    expect(await screen.findByText("Live")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Live: Front gate" })).toBeInTheDocument();
    expect(container.querySelector("[data-feed-state]")).toHaveAttribute("data-feed-state", "live");
    // The demo picture is marked with one small tag; no developer wording.
    expect(screen.getByText("Demo video")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/mock|test pattern|gateway/i);
    server.events.removeAllListeners();
    const all = seen.join("\n") + container.innerHTML;
    expect(all).not.toMatch(/rtsps?:\/\//);
    for (const secret of ["192.168.1.20", "cam-pass-1"]) expect(all).not.toContain(secret);
  });

  it("never requests a stream for a privacy-mode camera", async () => {
    cam().privacy_mode = true;
    const requests: string[] = [];
    server.events.on("request:start", ({ request }) => {
      requests.push(request.url);
    });
    nav.params = { id: "cam_front_gate" };
    await renderSignedIn("usr_ayesha", <LiveView />);
    expect(await screen.findByText("Privacy mode is on")).toBeInTheDocument();
    server.events.removeAllListeners();
    expect(requests.some((u) => u.includes("stream-session"))).toBe(false);
  });
});
