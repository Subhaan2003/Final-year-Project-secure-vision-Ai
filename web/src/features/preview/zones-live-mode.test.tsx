import { screen, waitFor, within } from "@testing-library/react";
import { http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { getDb } from "@/mocks/db";
import { server } from "@/mocks/node";
import { renderSignedIn } from "@/test/render";

// Live mode: MSW stands in for the real backend at the network level.
vi.mock("@/lib/config", async (original) => {
  const actual = await original<typeof import("@/lib/config")>();
  return { ...actual, config: { ...actual.config, apiMode: "live" } };
});

const { ZonesScreen } = await import("./zones");
const { AiSettingsScreen } = await import("./ai-settings");
const { previewZonesApi } = await import("@/lib/api/endpoints/preview");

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
  it("uses the real zones API and a labelled empty drawing area, not a fake picture", async () => {
    const calls = recordCalls();
    const { user, container } = await renderSignedIn("usr_ayesha", <ZonesScreen />);
    await user.selectOptions(await screen.findByLabelText("Camera"), "cam_front_gate");
    expect(await screen.findByText("No camera picture yet")).toBeInTheDocument();
    expect(container.querySelector("svg title")).toBeNull(); // the drawn mock scene has a title
    expect(screen.queryByRole("tab", { name: "Live view with zones" })).not.toBeInTheDocument();
    expect(calls).toContain("GET /zones");

    const list = (await screen.findByText(/Saved zones and lines · Front gate/)).closest("section")!;
    await user.click(await within(list).findByRole("button", { name: "Delete Porch" }));
    await user.click(screen.getByRole("button", { name: "Delete zone" }));
    await waitFor(() => expect(within(list).queryByText("Porch")).not.toBeInTheDocument());
    expect(calls.some((c) => c.startsWith("DELETE /zones/"))).toBe(true);
  });

  it("uses the real AI settings API", async () => {
    const calls = recordCalls();
    await renderSignedIn("usr_ayesha", <AiSettingsScreen />);
    expect(await screen.findByText("Not set up")).toBeInTheDocument();
    expect(calls.some((c) => /^GET \/cameras\/[^/]+\/ai-settings$/.test(c))).toBe(true);
  });

  it("keeps the event preview on its own demo zones, answered inside the browser", async () => {
    const cameraId = getDb().cameras.find((c) => c.id === "cam_front_gate")!.id;
    await renderSignedIn("usr_ayesha", <p>signed in</p>);
    const calls = recordCalls();
    const zones = await previewZonesApi.list(cameraId);
    expect(zones.map((z) => z.name)).toContain("Gate approach");
    expect(calls).not.toContain("GET /zones");
  });
});
