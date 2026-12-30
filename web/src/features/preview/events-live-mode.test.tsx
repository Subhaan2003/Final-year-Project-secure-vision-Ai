import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiUrl } from "@/lib/config";
import { clock, DAY } from "@/mocks/clock";
import { server } from "@/mocks/node";
import { preview, type MockEvent } from "@/mocks/preview/store";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";

// Live mode: MSW stands in for the real backend at the network level.
vi.mock("@/lib/config", async (original) => {
  const actual = await original<typeof import("@/lib/config")>();
  return { ...actual, config: { ...actual.config, apiMode: "live" } };
});

const { EventsList } = await import("./events");
const { EventDetail } = await import("./event-detail");
const { DailyTimeline } = await import("./timeline");
const { IncidentDetail } = await import("./incidents");
const { NotificationsList } = await import("./notifications");

const SIGNED = "https://files.example.com/evidence/shot.png?token=t1";

/** Leaves only these events in the "backend", each based on the newest person event. */
function backendEvents(...changes: Partial<MockEvent>[]): MockEvent[] {
  const data = preview();
  const base = data.events.find((e) => e.type === "person" && e.camera_id === "cam_front_gate")!;
  data.events = changes.map((c, i) => ({
    ...structuredClone(base),
    id: `EVT-${5001 + i}`,
    occurred_at: clock.now() - (i + 1) * 1000,
    review: { status: "unreviewed", reason: null, note: null, reviewed_at: null },
    incident_id: null,
    ...c,
  }));
  return data.events;
}

/** Answers for evidence links; returns the paths that were asked for. */
function storage(url: string | null = SIGNED, status = 200): string[] {
  const calls: string[] = [];
  server.use(
    http.get(apiUrl("/evidence/view-urls"), ({ request }) => {
      const ids = new URL(request.url).searchParams.get("ids")!;
      calls.push(`list ${ids}`);
      return HttpResponse.json({ items: ids.split(",").map((id) => ({ evidence_id: id, url })), expires_in: 300 });
    }),
    http.get(apiUrl("/evidence/:id/view-url"), ({ params }) => {
      calls.push(String(params.id));
      return status === 200
        ? HttpResponse.json({ url, expires_in: 300, expires_at: "" })
        : HttpResponse.json({ error: { code: "X", message: "Storage is not available right now." } }, { status });
    }),
  );
  return calls;
}

async function openEvent(change: Partial<MockEvent>) {
  const [event] = backendEvents(change);
  nav.params = { id: event.id };
  const view = await renderSignedIn("usr_ayesha", <EventDetail />);
  await screen.findByRole("heading", { level: 1 });
  return { event, ...view };
}

beforeEach(() => {
  nav.push.mockClear();
});

describe("Events in live mode", () => {
  it("lists real events with their snapshots, asking for all links at once", async () => {
    backendEvents(
      { media: { kind: "snapshot", evidence_id: "a" }, simulated: true },
      { media: { kind: "snapshot", evidence_id: "b" } },
      { media: { kind: "none" } },
    );
    const calls = storage();
    const { container } = await renderSignedIn("usr_ayesha", <EventsList />);
    await waitFor(() => expect(container.querySelectorAll("img")).toHaveLength(2));
    expect(container.querySelector("img")).toHaveAttribute("src", SIGNED);
    expect(calls).toEqual(["list a,b"]);
    expect(screen.getAllByText("Simulated")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: "Events" })).toBeInTheDocument();
    expect(screen.queryByText("Preview")).not.toBeInTheDocument();
  });

  it("shows the snapshot with the real zone, and downloads it with a new link", async () => {
    const zone = preview().zones.find((z) => z.camera_id === "cam_front_gate" && z.kind === "restricted")!;
    const calls = storage();
    const { user, event } = await openEvent({
      type: "zone_entry",
      zone_id: zone.id,
      zone_name: "Old zone name",
      media: { kind: "snapshot", evidence_id: "a" },
    });
    expect(await screen.findByRole("img", { name: /^Snapshot: / })).toHaveAttribute("src", SIGNED);
    expect(await screen.findByRole("img", { name: `Zone ${zone.name}` })).toBeInTheDocument();
    expect(screen.getByText("Old zone name")).toBeInTheDocument(); // the name at the time of the event
    expect(screen.queryByText("Preview")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create incident" })).not.toBeInTheDocument(); // no backend yet

    let saved = "";
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      saved = this.href;
    });
    await user.click(screen.getByRole("button", { name: "Download evidence" }));
    await waitFor(() => expect(saved).toBe(`${SIGNED}&download=${event.id}-evidence.png`));
    expect(calls).toEqual(["a", "a"]);
    click.mockRestore();
  });

  it("does not draw a zone that was changed after the event", async () => {
    const zone = preview().zones.find((z) => z.camera_id === "cam_front_gate" && z.kind === "restricted")!;
    zone.updated_at = clock.now();
    storage();
    await openEvent({
      type: "zone_entry",
      zone_id: zone.id,
      zone_name: zone.name,
      occurred_at: clock.now() - DAY,
      media: { kind: "snapshot", evidence_id: "a" },
    });
    await screen.findByRole("img", { name: /^Snapshot: / });
    expect(screen.queryByRole("img", { name: /^Zone / })).not.toBeInTheDocument();
  });

  it("opens an event whose evidence was never uploaded, and it can be reviewed", async () => {
    storage(null, 404);
    const { user } = await openEvent({ media: { kind: "snapshot", evidence_id: "a" } });
    expect(await screen.findByText("The evidence is not available")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirm event" }));
    expect(await screen.findByRole("button", { name: "Change review" })).toBeInTheDocument();
  });

  it("offers to try again when storage does not answer or the picture does not load", async () => {
    storage(null, 409);
    const { user } = await openEvent({ media: { kind: "snapshot", evidence_id: "a" } });
    expect(await screen.findByText("Storage is not available right now.")).toBeInTheDocument();
    storage();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    const picture = await screen.findByRole("img", { name: /^Snapshot: / });
    fireEvent.error(picture);
    expect(screen.getByText("The snapshot could not be loaded.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("img", { name: /^Snapshot: / })).toBeInTheDocument();
  });

  it("plays a clip", async () => {
    storage();
    const { container } = await openEvent({ media: { kind: "clip", seconds: 9, evidence_id: "c" } });
    await waitFor(() => expect(container.querySelector("video")).toHaveAttribute("src", SIGNED));
    expect(screen.getByText(/Short clip \(9 s\)/)).toBeInTheDocument();
  });

  it("explains deleted evidence without asking for a link", async () => {
    const calls = storage();
    await openEvent({ camera_id: null, zone_id: null, media: { kind: "snapshot", evidence_id: null } });
    expect(screen.getByText("The evidence was deleted")).toBeInTheDocument();
    expect(screen.getByText("(removed)")).toBeInTheDocument();
    expect(calls).toEqual([]);
  });

  it("explains an event that was sent without evidence", async () => {
    const calls = storage();
    await openEvent({ media: { kind: "none" } });
    expect(screen.getByText("No snapshot or clip")).toBeInTheDocument();
    expect(calls).toEqual([]);
  });

  it("puts every event of a busy day on the timeline, also those of a removed camera", async () => {
    const noon = new Date(clock.now() - DAY);
    noon.setHours(12, 0, 0, 0);
    backendEvents(
      ...Array.from({ length: 130 }, (_, i) => ({
        occurred_at: noon.getTime() + i * 1000,
        media: { kind: "none" as const },
        ...(i === 129 ? { camera_id: null, camera_name: "Old camera" } : {}),
      })),
    );
    const { user } = await renderSignedIn("usr_ayesha", <DailyTimeline />);
    await user.click(screen.getByRole("button", { name: "Previous day" }));
    const row = (await screen.findByTitle("Old camera")).closest("li")!;
    expect(within(row).getAllByRole("link")).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: /^12:0\d.*\(EVT-/ })).toHaveLength(130);
    expect(screen.queryByText("Preview")).not.toBeInTheDocument();
  });
});

describe("pages that are still a preview never open a real event by its demo number", () => {
  it("incidents and notifications", async () => {
    const incident = preview().incidents[0];
    nav.params = { id: incident.id };
    nav.pathname = `/homeowner/incidents/${incident.id}`;
    const { unmount } = await renderSignedIn("usr_ayesha", <IncidentDetail />);
    expect(await screen.findByText(/^EVT-\d+$/, { selector: "p" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^EVT-/ })).not.toBeInTheDocument();
    unmount();

    const { user } = await renderSignedIn("usr_ayesha", <NotificationsList />);
    const first = (await screen.findAllByRole("button", { name: /Unread ·/ }))[0];
    await user.click(first);
    expect(await screen.findByRole("tab", { name: "Unread (5)" })).toBeInTheDocument();
    expect(nav.push).not.toHaveBeenCalled();
  });
});
