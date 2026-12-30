import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiUrl } from "@/lib/config";
import { clock, MINUTE } from "@/mocks/clock";
import { server } from "@/mocks/node";
import { preview, type MockEvent } from "@/mocks/preview/store";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";

// Live mode: MSW stands in for the real backend at the network level.
vi.mock("@/lib/config", async (original) => {
  const actual = await original<typeof import("@/lib/config")>();
  return { ...actual, config: { ...actual.config, apiMode: "live" } };
});
// These pages must never use the demo data that live mode keeps in the browser.
vi.mock("@/lib/api/preview-live", () => ({
  previewFetch: () => {
    throw new Error("demo data on a finished page");
  },
}));

const { EventDetail } = await import("./event-detail");
const { IncidentDetail, IncidentsLayout } = await import("./incidents");
const { NotificationsList, NotificationSettingsScreen } = await import("./notifications");

const SIGNED = "https://files.example.com/evidence/shot.png?token=t1";

/** One new event in the "backend". */
function backendEvent(change: Partial<MockEvent> = {}): MockEvent {
  const data = preview();
  const base = data.events.find((e) => e.type === "person" && e.camera_id === "cam_front_gate")!;
  const event: MockEvent = {
    ...structuredClone(base),
    id: "EVT-5001",
    occurred_at: clock.now() - 1000,
    media: { kind: "snapshot", evidence_id: "a" },
    review: { status: "unreviewed", reason: null, note: null, reviewed_at: null },
    incident_id: null,
    ...change,
  };
  data.events.push(event);
  return event;
}

function openIncident(id: string) {
  nav.params = { id };
  nav.pathname = `/homeowner/incidents/${id}`;
  return renderSignedIn("usr_ayesha", <IncidentDetail />);
}

beforeEach(() => {
  nav.push.mockClear();
  server.use(
    http.get(apiUrl("/evidence/view-urls"), () => HttpResponse.json({ items: [{ evidence_id: "a", url: SIGNED }], expires_in: 300 })),
    http.get(apiUrl("/evidence/:id/view-url"), () => HttpResponse.json({ url: SIGNED, expires_in: 300, expires_at: "" })),
  );
});

describe("Incidents in live mode", () => {
  it("creates an incident from a real event and shows the event's picture, link and later review", async () => {
    const event = backendEvent({ simulated: true });
    nav.params = { id: event.id };
    const detail = await renderSignedIn("usr_ayesha", <EventDetail />);
    await detail.user.click(await screen.findByRole("button", { name: "Create incident" }));
    await detail.user.click(screen.getByRole("button", { name: "Create incident" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith(expect.stringMatching(/\/incidents\/INC-\d+$/)));
    detail.unmount();

    // The Homeowner looks again later: it was the cat.
    event.review = { status: "false_alarm", reason: "Animal", note: null, reviewed_at: clock.now() };
    const { container } = await openIncident(event.incident_id!);
    expect(await screen.findByRole("link", { name: event.id })).toHaveAttribute("href", `/homeowner/events/${event.id}`);
    await waitFor(() => expect(container.querySelector("img")).toHaveAttribute("src", SIGNED));
    expect(screen.getByText("False positive")).toBeInTheDocument();
    expect(screen.getByText("Simulated")).toBeInTheDocument();
    expect(screen.getByText(/later marked as a false positive\. The incident and its history stay\./)).toBeInTheDocument();
    expect(screen.getByText(`Incident created from ${event.id}`)).toBeInTheDocument();
    expect(screen.queryByText("Preview")).not.toBeInTheDocument();
  });

  it("shows the incident that another tab created in the meantime", async () => {
    const event = backendEvent();
    nav.params = { id: event.id };
    const { user } = await renderSignedIn("usr_ayesha", <EventDetail />);
    await user.click(await screen.findByRole("button", { name: "Create incident" }));
    event.incident_id = "INC-1001";
    await user.click(screen.getByRole("button", { name: "Create incident" }));
    expect(await screen.findByRole("link", { name: "INC-1001" })).toBeInTheDocument();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("shows the current state when another tab closed the incident first", async () => {
    const incident = preview().incidents.find((i) => i.status === "open")!;
    const { user } = await openIncident(incident.id);
    await user.selectOptions(await screen.findByLabelText("Status"), "under_review");
    await waitFor(() => expect(incident.status).toBe("under_review"));
    incident.status = "closed";
    await user.selectOptions(screen.getByLabelText("Status"), "closed");
    expect(await screen.findByRole("button", { name: "Reopen" })).toBeInTheDocument();
    expect(screen.getByText("The incident is already Closed.")).toBeInTheDocument();
  });

  it("does not say that evidence was deleted when the server did not answer", async () => {
    server.use(http.get(apiUrl("/events/:id"), () => HttpResponse.json({ error: { code: "SERVER_ERROR", message: "Not available." } }, { status: 503 })));
    await openIncident(preview().incidents[0].id);
    expect(await screen.findByText("Not available.")).toBeInTheDocument();
    expect(screen.queryByText(/was deleted/)).not.toBeInTheDocument();
  });

  it("lists incidents without a Preview label", async () => {
    nav.pathname = "/homeowner/incidents";
    await renderSignedIn("usr_ayesha", <IncidentsLayout>{null}</IncidentsLayout>);
    expect(await screen.findByText(preview().incidents[0].id)).toBeInTheDocument();
    expect(screen.queryByText("Preview")).not.toBeInTheDocument();
  });
});

describe("Notifications in live mode", () => {
  it("opens the real event, marks the alert as read, and labels simulated and late ones", async () => {
    const event = backendEvent({ simulated: true, occurred_at: clock.now() - 180 * MINUTE });
    preview().notifications = [
      { ...preview().notifications[0], id: "n1", event_id: event.id, title: "Late alert", created_at: clock.now(), read: false },
    ];
    const { user } = await renderSignedIn("usr_ayesha", <NotificationsList />);
    const alert = await screen.findByRole("button", { name: /^Late alert/ });
    expect(alert).toHaveTextContent("Unread · 3 hours ago · received just now");
    expect(screen.getByText("Simulated")).toBeInTheDocument();
    expect(screen.queryByText("Preview")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/phone/i);
    await user.click(alert);
    expect(nav.push).toHaveBeenCalledWith(`/homeowner/events/${event.id}`);
    expect(await screen.findByRole("tab", { name: "Unread (0)" })).toBeInTheDocument();
  });

  it("does not mention arrival for an alert that came at once", async () => {
    await renderSignedIn("usr_ayesha", <NotificationsList />);
    await screen.findAllByRole("button", { name: /Unread ·/ });
    expect(screen.queryByText(/received/)).not.toBeInTheDocument();
  });

  it("saves the settings", async () => {
    const { user } = await renderSignedIn("usr_ayesha", <NotificationSettingsScreen />);
    await user.click(await screen.findByRole("switch", { name: /^Person/ }));
    await user.click(await screen.findByRole("switch", { name: /^Front gate/ }));
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("Notification settings saved.")).toBeInTheDocument();
    expect(preview().notificationSettings.usr_ayesha).toMatchObject({
      by_type: { person: false, fire_smoke: true },
      by_camera: { cam_front_gate: false },
    });
  });
});
