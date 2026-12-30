import { screen, waitFor, within } from "@testing-library/react";
import { delay, http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { browserTimeZone } from "@/lib/api/endpoints/insights";
import type { SystemHealth } from "@/lib/api/preview-types";
import { apiUrl } from "@/lib/config";
import { clock, DAY } from "@/mocks/clock";
import { getDb } from "@/mocks/db";
import { server } from "@/mocks/node";
import { preview, type MockEvent } from "@/mocks/preview/store";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";

// Live mode: MSW stands in for the real backend at the network level.
vi.mock("@/lib/config", async (original) => {
  const actual = await original<typeof import("@/lib/config")>();
  return { ...actual, config: { ...actual.config, apiMode: "live" } };
});
const saveBlob = vi.hoisted(() => vi.fn());
vi.mock("./scene", async (original) => ({ ...(await original<typeof import("./scene")>()), saveBlob }));

const { AnalyticsScreen } = await import("./analytics");
const { Dashboard } = await import("./dashboard");
const { EventDetail } = await import("./event-detail");
const { IncidentDetail } = await import("./incidents");
const { RetentionScreen } = await import("./retention");
const { SystemHealthScreen } = await import("./system-health");

const SIGNED = "https://files.example.com/evidence/shot.png?token=t1";

/** Leaves only these events in the "backend". */
function backendEvents(...changes: Partial<MockEvent>[]): MockEvent[] {
  const data = preview();
  const base = data.events.find((e) => e.type === "person" && e.camera_id === "cam_front_gate")!;
  data.events = changes.map((c, i) => ({
    ...structuredClone(base),
    id: `EVT-${5001 + i}`,
    occurred_at: clock.now() - (i + 1) * 10,
    review: { status: "unreviewed", reason: null, note: null, reviewed_at: null },
    incident_id: null,
    ...c,
  }));
  return data.events;
}

/** The addresses of the API calls that really leave the page. */
function recordCalls(): URL[] {
  const calls: URL[] = [];
  server.use(
    http.all("*", ({ request }) => {
      calls.push(new URL(request.url));
    }),
  );
  return calls;
}

/** The number tiles come first on the page; the same words can appear again further down. */
const tile = (label: string) => screen.getAllByText(label)[0].closest("div")!;

beforeEach(() => {
  saveBlob.mockClear();
  server.use(
    http.get(apiUrl("/evidence/view-urls"), () => HttpResponse.json({ items: [{ evidence_id: "a", url: SIGNED }], expires_in: 300 })),
    http.get(apiUrl("/evidence/:id/view-url"), () => HttpResponse.json({ url: SIGNED, expires_in: 300, expires_at: "" })),
  );
});

describe("Dashboard in live mode", () => {
  it("shows real numbers in the browser's time zone, and says how many are simulated", async () => {
    backendEvents({ simulated: true }, {}, { occurred_at: clock.now() - 3 * DAY, simulated: true });
    const calls = recordCalls();
    await renderSignedIn("usr_ayesha", <Dashboard />);
    await waitFor(() => expect(tile("Events today")).toHaveTextContent("2Potential detections · includes 1 simulated"));
    expect(tile("Needs review")).toHaveTextContent("3Waiting for your decision · includes 2 simulated");
    expect(screen.getByText("Potential events per day, last 7 days · includes 2 simulated")).toBeInTheDocument();
    const asked = calls.find((u) => u.pathname.endsWith("/analytics"))!;
    expect(asked.searchParams.get("time_zone")).toBe(browserTimeZone());
    expect(asked.searchParams.get("days")).toBe("7");
    expect(screen.queryByText("Preview")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/streaming/i);
  });

  it("without cameras and events shows zeros, not invented data", async () => {
    backendEvents();
    getDb().cameras = [];
    preview().incidents = [];
    await renderSignedIn("usr_ayesha", <Dashboard />);
    await waitFor(() => expect(tile("Cameras online")).toHaveTextContent("0 / 0No cameras yet"));
    await waitFor(() => expect(tile("Events today")).toHaveTextContent("0Potential detections"));
    expect(tile("Open incidents")).toHaveTextContent("00 critical");
    expect(document.body.textContent).not.toMatch(/simulated/i);
  });

  it("shows an error instead of numbers when the server does not answer", async () => {
    server.use(http.get(apiUrl("/analytics"), () => HttpResponse.json({ error: { code: "SERVER_ERROR", message: "Not available." } }, { status: 503 })));
    await renderSignedIn("usr_ayesha", <Dashboard />);
    expect(await screen.findByText("Not available.")).toBeInTheDocument();
    expect(tile("Events today")).toHaveTextContent("–");
  });
});

describe("Analytics in live mode", () => {
  it("counts simulated events and removed cameras, and the report has the same numbers", async () => {
    backendEvents({ simulated: true }, { camera_id: null, camera_name: "=Old gate" }, { type: "fire_smoke" });
    const { user } = await renderSignedIn("usr_ayesha", <AnalyticsScreen />);
    expect(await screen.findByText(/Everything on this page includes 1 simulated event: test data/)).toBeInTheDocument();
    expect(tile("Potential events")).toHaveTextContent("33 today · includes 1 simulated");
    const cameras = screen.getByRole("list", { name: "Events by camera" });
    expect(within(cameras).getByText("=Old gate (removed)")).toBeInTheDocument();
    expect(screen.queryByText("Preview")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Download report (CSV)" }));
    const csv = await (saveBlob.mock.calls[0][0] as Blob).text();
    expect(csv).toContain("Potential events,3");
    expect(csv).toContain('"Simulated (test data, included)",1');
    expect(csv).toContain("'=Old gate (removed),");
    expect(csv).toContain("Fire or smoke,1");
  });

  it("does not offer the report while the numbers of another filter are still on the page", async () => {
    backendEvents({}, { camera_id: "cam_backyard", camera_name: "Backyard" });
    const { user } = await renderSignedIn("usr_ayesha", <AnalyticsScreen />);
    await waitFor(() => expect(tile("Potential events")).toHaveTextContent("22 today"));
    const calls: string[] = [];
    server.use(
      http.get(apiUrl("/analytics"), async ({ request }) => {
        calls.push(new URL(request.url).searchParams.get("camera_id") ?? "");
        await delay(150);
      }),
    );
    await user.selectOptions(await screen.findByLabelText("Camera"), "cam_backyard");
    const download = screen.getByRole("button", { name: "Download report (CSV)" });
    expect(download).toBeDisabled();
    await waitFor(() => expect(tile("Potential events")).toHaveTextContent("11 today"));
    expect(download).toBeEnabled();
    expect(calls).toEqual(["cam_backyard"]);
    await user.click(download);
    expect(await (saveBlob.mock.calls[0][0] as Blob).text()).toMatch(/Cameras,Backyard\r\n[\s\S]*Potential events,1\r\n/);
  });
});

describe("Evidence retention in live mode", () => {
  it("shows on the event and its incident until when the evidence is kept", async () => {
    const at = clock.now() - 2 * DAY;
    const [event] = backendEvents({ occurred_at: at, media: { kind: "snapshot", evidence_id: "a" } });
    const date = new Date(at + 30 * DAY).toLocaleDateString(undefined, { dateStyle: "medium" });
    nav.params = { id: event.id };
    const detail = await renderSignedIn("usr_ayesha", <EventDetail />);
    const text = `This snapshot is kept until ${date}. The daily cleanup then deletes it; the event stays.`;
    expect(await screen.findByText(text)).toBeInTheDocument();
    detail.unmount();

    const incident = preview().incidents.find((i) => i.status === "open")!;
    incident.event_ids = [event.id];
    nav.params = { id: incident.id };
    const page = await renderSignedIn("usr_ayesha", <IncidentDetail />);
    expect(await screen.findByText(text)).toBeInTheDocument();
    page.unmount();

    event.media = { kind: "snapshot", evidence_id: null };
    await renderSignedIn("usr_ayesha", <IncidentDetail />);
    expect(await screen.findByText("The evidence was deleted. The incident keeps its notes and history.")).toBeInTheDocument();
    expect(screen.queryByText(/is kept until/)).not.toBeInTheDocument();
  });

  it("says so when the time is over but the cleanup has not run yet", async () => {
    const [event] = backendEvents({ media: { kind: "clip", seconds: 5, evidence_id: "a" } });
    nav.params = { id: event.id };
    server.use(
      http.get(apiUrl("/events/:id"), () =>
        HttpResponse.json({
          ...event,
          occurred_at: new Date(event.occurred_at).toISOString(),
          evidence_delete_at: new Date(Date.now() - 1000).toISOString(),
        }),
      ),
    );
    await renderSignedIn("usr_ayesha", <EventDetail />);
    expect(await screen.findByText("The time this clip is kept is over. The next daily cleanup deletes it.")).toBeInTheDocument();
  });

  it("shows the real retention numbers", async () => {
    backendEvents({}, { occurred_at: clock.now() - 25 * DAY }, { media: { kind: "none" } });
    const calls = recordCalls();
    await renderSignedIn("usr_ayesha", <RetentionScreen />);
    expect(await screen.findByText("30 days")).toBeInTheDocument();
    expect(screen.getByText("Snapshots and clips kept now").nextElementSibling).toHaveTextContent("2");
    expect(screen.getByText("Time is over within 7 days").nextElementSibling).toHaveTextContent("1");
    expect(screen.getByText(/Their events and incidents stay\./)).toBeInTheDocument();
    expect(calls.map((u) => u.pathname)).toContain(new URL(apiUrl("/evidence-retention")).pathname);
  });
});

describe("System health in live mode", () => {
  const never: SystemHealth = {
    checked_at: new Date().toISOString(),
    api_version: "9.9.9",
    database: { state: "healthy", response_ms: 3.4, connections: 5, max_connections: 60 },
    cleanup: { state: "down", enabled: false, last_run_at: null, last_success_at: null, files_deleted: null, message: "Off: no token." },
    machines: [
      {
        id: "m1", name: "Home machine", owner_name: "Ayesha Khan", property_name: "Home, Lahore", state: "unknown",
        last_contact_at: null, cameras_total: 2, cameras_online: 0, software_version: null,
        message: "This machine has never contacted the server.",
      },
    ],
  };

  it("measures the answer time itself and says what was never reported", async () => {
    server.use(http.get(apiUrl("/admin/system-health"), () => HttpResponse.json(never)));
    const calls = recordCalls();
    await renderSignedIn("usr_admin", <SystemHealthScreen />);
    expect(await screen.findByText("9.9.9")).toBeInTheDocument();
    expect(screen.getByText("Answer time to this browser").nextElementSibling).toHaveTextContent(/^\d+ ms$/);
    expect(calls.some((u) => u.pathname.endsWith("/health"))).toBe(true);
    expect(screen.getByText("3.4 ms")).toBeInTheDocument();
    expect(screen.getByText("5 / 60")).toBeInTheDocument();
    const row = screen.getByText("Home machine").closest("tr")!;
    expect(row).toHaveTextContent("Never seen");
    expect(row).toHaveTextContent("Not reported");
    expect(row).toHaveTextContent("0 / 2");
    expect(screen.getByText("Off")).toBeInTheDocument();
    expect(screen.getByText("Off: no token.")).toBeInTheDocument();
    expect(screen.queryByText("Preview")).not.toBeInTheDocument();
  });

  it("tells a database problem from a server that does not answer", async () => {
    server.use(http.get(apiUrl("/admin/system-health"), () => HttpResponse.json({ error: { code: "SERVER_ERROR", message: "Not available." } }, { status: 503 })));
    await renderSignedIn("usr_admin", <SystemHealthScreen />);
    expect(await screen.findByText(/Not available\. The application server itself answers \(\d+ ms\)\./)).toBeInTheDocument();
  });
});
