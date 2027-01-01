import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { server } from "@/mocks/node";
import { renderSignedIn } from "@/test/render";

// Live mode: MSW stands in for the real backend at the network level.
vi.mock("@/lib/config", async (original) => {
  const actual = await original<typeof import("@/lib/config")>();
  return { ...actual, config: { ...actual.config, apiMode: "live" } };
});

const { ZonesScreen } = await import("./zones");
const { AiSettingsScreen } = await import("./ai-settings");

const GATEWAY = "https://home.example.ts.net/cameras/cam_front_gate";
const NO_MACHINE = { token: "", expires_in: 0, expires_at: new Date().toISOString(), gateway_url: "", protocol: "hls", problem: "machine_offline" };
const READY = { token: "stream-token-1", expires_in: 300, expires_at: new Date(Date.now() + 300_000).toISOString(), gateway_url: GATEWAY, protocol: "hls", problem: null };

/** Records the API calls that really leave the page. */
function recordCalls(): string[] {
  const calls: string[] = [];
  server.use(
    http.all("*", ({ request }) => {
      calls.push(`${request.method} ${new URL(request.url).pathname.replace("/api/v1", "")}`);
    }),
  );
  return calls;
}

describe("Zones and AI settings in live mode", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses the real zones API and a labelled empty drawing area, not a fake picture", async () => {
    server.use(http.post("*/stream-session", () => HttpResponse.json(NO_MACHINE)));
    const calls = recordCalls();
    const { user, container } = await renderSignedIn("usr_ayesha", <ZonesScreen />);
    await user.selectOptions(await screen.findByLabelText("Camera"), "cam_front_gate");
    expect(await screen.findByText("No camera picture")).toBeInTheDocument();
    expect(screen.getByText(/The computer at home cannot be reached\./)).toBeInTheDocument();
    expect(container.querySelector("svg title")).toBeNull(); // the drawn mock scene has a title
    expect(calls).toContain("GET /zones");

    const list = (await screen.findByText(/Saved zones and lines · Front gate/)).closest("section")!;
    await user.click(await within(list).findByRole("button", { name: "Delete Porch" }));
    await user.click(screen.getByRole("button", { name: "Delete zone" }));
    await waitFor(() => expect(within(list).queryByText("Porch")).not.toBeInTheDocument());
    expect(calls.some((c) => c.startsWith("DELETE /zones/"))).toBe(true);
  });

  it("draws on a real picture in the camera's own shape, and takes a new one when asked", async () => {
    // jsdom does not load images: this one is an upright picture, 720 x 1280.
    vi.stubGlobal("Image", class {
      naturalWidth = 720;
      naturalHeight = 1280;
      onload?: () => void;
      set src(_: string) {
        queueMicrotask(() => this.onload?.());
      }
    });
    let made = 0;
    URL.createObjectURL = vi.fn(() => `blob:picture-${++made}`);
    URL.revokeObjectURL = vi.fn();
    const asked: (string | null)[] = [];
    let status = 200;
    server.use(
      http.post("*/cameras/:id/stream-session", ({ params }) => HttpResponse.json(params.id === "cam_front_gate" ? READY : NO_MACHINE)),
      http.get(`${GATEWAY}/picture.jpg`, ({ request }) => {
        asked.push(request.headers.get("Authorization"));
        return status === 200 ? new HttpResponse(new Uint8Array([255, 216]), { headers: { "Content-Type": "image/jpeg" } }) : new HttpResponse(null, { status });
      }),
    );
    const { user, unmount } = await renderSignedIn("usr_ayesha", <ZonesScreen />);
    await user.selectOptions(await screen.findByLabelText("Camera"), "cam_front_gate");
    const picture = await screen.findByAltText("Snapshot of Front gate");
    expect(picture).toHaveAttribute("src", "blob:picture-1");
    const area = picture.parentElement!;
    expect(area.style.aspectRatio).toBe("900 / 1600");
    expect(area.querySelector("svg")).toHaveAttribute("viewBox", "0 0 900 1600");
    expect(asked).toEqual(["Bearer stream-token-1"]);

    await user.click(screen.getByRole("button", { name: "New picture" }));
    await waitFor(() => expect(screen.getByAltText("Snapshot of Front gate")).toHaveAttribute("src", "blob:picture-2"));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:picture-1");

    // The old picture stays when a new one is not possible, with the reason.
    status = 503;
    await user.click(screen.getByRole("button", { name: "New picture" }));
    expect(await screen.findByText("No new picture: The camera sends no picture at the moment.")).toBeInTheDocument();
    expect(screen.getByAltText("Snapshot of Front gate")).toHaveAttribute("src", "blob:picture-2");
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:picture-2"); // nothing is kept
  });

  it("uses the real AI settings API", async () => {
    const calls = recordCalls();
    await renderSignedIn("usr_ayesha", <AiSettingsScreen />);
    expect(await screen.findByText("Not set up")).toBeInTheDocument();
    expect(calls.some((c) => /^GET \/cameras\/[^/]+\/ai-settings$/.test(c))).toBe(true);
  });
});
