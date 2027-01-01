import { screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { navByRole } from "@/components/layout/app-shell";
import type { Analytics } from "@/lib/api/preview-types";
import { getDb } from "@/mocks/db";
import { preview } from "@/mocks/preview/store";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { AiSettingsScreen } from "./ai-settings";
import { AnalyticsScreen, analyticsCsv } from "./analytics";
import { Dashboard } from "./dashboard";
import { EventDetail } from "./event-detail";
import { EventsList } from "./events";
import { IncidentDetail, IncidentsLayout } from "./incidents";
import { NotificationsList, NotificationSettingsScreen } from "./notifications";
import { RetentionScreen } from "./retention";
import { SystemHealthScreen } from "./system-health";
import { DailyTimeline } from "./timeline";
import { ZonesScreen } from "./zones";

const homeowner = (ui: ReactElement) => renderSignedIn("usr_ayesha", ui);

describe("pages", () => {
  it.each([
    ["Dashboard", <Dashboard key="d" />],
    ["Analytics", <AnalyticsScreen key="an" />],
    ["Evidence retention", <RetentionScreen key="r" />],
    ["Events", <EventsList key="e" />],
    ["Daily timeline", <DailyTimeline key="t" />],
    ["Incidents", <IncidentsLayout key="i">{null}</IncidentsLayout>],
    ["Notifications", <NotificationsList key="n" />],
    ["Notification settings", <NotificationSettingsScreen key="ns" />],
    ["Zones", <ZonesScreen key="z" />],
    ["AI settings", <AiSettingsScreen key="a" />],
  ])("%s has no Preview label and no developer notes", async (title, ui) => {
    await homeowner(ui);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    expect(screen.queryByText("Preview")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/planned for Sprint|Demo data|mock|simulat/i);
  });

  it("System health shows each machine (DR-04)", async () => {
    await renderSignedIn("usr_admin", <SystemHealthScreen />);
    expect(screen.queryByText("Preview")).not.toBeInTheDocument();
    expect(await screen.findByText("Bilal Ahmed")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/mock|simulat/i);
    expect(screen.getByText("No contact for more than 2 minutes. The machine may be off or offline.")).toBeInTheDocument();
  });

  it("has one menu per role with every page", () => {
    expect(navByRole.Administrator.map((i) => i.label)).toEqual(["Homeowners", "Platform settings", "Audit log", "System health"]);
    expect(navByRole.Homeowner.map((i) => i.label)).toEqual([
      "Dashboard",
      "Live monitoring",
      "Events",
      "Incidents",
      "Notifications",
      "Cameras",
      "Properties",
      "Zones",
      "AI settings",
      "Analytics",
      "Evidence retention",
    ]);
  });
});

describe("events (EE-01..04, SA-07, FS-07)", () => {
  it("filters to events that still need review", async () => {
    const { user } = await homeowner(<EventsList />);
    const total = await screen.findByText(/^\d+ events$/);
    const all = Number(total.textContent!.split(" ")[0]);
    await user.click(screen.getByRole("tab", { name: "Needs review" }));
    const unreviewed = preview().events.filter((e) => e.review.status === "unreviewed").length;
    await waitFor(() => expect(screen.getByText(`${unreviewed} events`)).toBeInTheDocument());
    expect(unreviewed).toBeLessThan(all);
  });

  it("marks an event as a false positive only with a reason", async () => {
    const event = [...preview().events].reverse().find((e) => e.type === "person" && e.review.status === "unreviewed")!;
    nav.params = { id: event.id };
    const { user } = await homeowner(<EventDetail />);
    await user.click(await screen.findByRole("button", { name: "Mark as false positive" }));
    await user.click(screen.getByRole("button", { name: "Save as false positive" }));
    expect(await screen.findByText("Choose a reason.")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Reason"), "Animal");
    await user.click(screen.getByRole("button", { name: "Save as false positive" }));
    expect(await screen.findByText("Reason: Animal")).toBeInTheDocument();
    expect(preview().events.find((e) => e.id === event.id)!.review.status).toBe("false_alarm");
    expect(screen.getByRole("button", { name: /download evidence/i })).toBeInTheDocument();
  });

  it("creates an incident from an event", async () => {
    const event = [...preview().events].reverse().find((e) => e.review.status === "unreviewed" && !e.incident_id)!;
    nav.params = { id: event.id };
    const { user } = await homeowner(<EventDetail />);
    await user.click(await screen.findByRole("button", { name: "Create incident" }));
    await user.selectOptions(screen.getByLabelText("Severity"), "critical");
    await user.click(screen.getByRole("button", { name: "Create incident" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith(expect.stringMatching(/^\/homeowner\/incidents\/INC-\d+$/)));
    const created = preview().incidents.at(-1)!;
    expect(created).toMatchObject({ severity: "critical", event_ids: [event.id] });
  });
});

describe("incidents (IM-07, IM-08)", () => {
  it("reopens a closed incident only with a reason and shows it in the timeline", async () => {
    const closed = preview().incidents.find((i) => i.status === "closed")!;
    nav.params = { id: closed.id };
    nav.pathname = `/homeowner/incidents/${closed.id}`;
    const { user } = await homeowner(<IncidentDetail />);
    await user.click(await screen.findByRole("button", { name: "Reopen" }));
    await user.click(screen.getByRole("button", { name: "Reopen incident" }));
    expect(await screen.findByText(/Say why you are reopening it/)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Why are you reopening it?"), "The gate was open again");
    await user.click(screen.getByRole("button", { name: "Reopen incident" }));
    expect(await screen.findByText("Reopened as Open: The gate was open again")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Escalate" })).toBeEnabled();
  });
});

describe("notifications and AI settings", () => {
  it("marks all notifications as read", async () => {
    const { user } = await homeowner(<NotificationsList />);
    expect(await screen.findByRole("tab", { name: "Unread (6)" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(await screen.findByRole("tab", { name: "Unread (0)" })).toBeInTheDocument();
  });

  it("keeps the face-obscured indicator off by default and saves the sensitivity (PD-04, SA-08)", async () => {
    const { user } = await homeowner(<AiSettingsScreen />);
    await user.selectOptions(await screen.findByLabelText("Camera"), "cam_front_gate");
    const sw = await screen.findByRole("switch", { name: "Face-obscured indicator" });
    expect(sw).toHaveAttribute("aria-checked", "false");
    await user.click(screen.getByRole("radio", { name: /High/ }));
    await user.click(sw);
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText(/Saved\. The on-premises machine/)).toBeInTheDocument();
    expect(preview().aiSettings.cam_front_gate).toEqual({ sensitivity: "high", face_obscured: true });
  });

  it("shows the AI as not set up, never as running (PD-06)", async () => {
    await homeowner(<AiSettingsScreen />);
    expect(await screen.findByText("Not set up")).toBeInTheDocument();
    expect(screen.queryByText("Running")).not.toBeInTheDocument();
    expect(screen.queryByText(/^Since/)).not.toBeInTheDocument();
  });

  it("does not offer the face-obscured indicator without suspicious activity", async () => {
    const { user } = await homeowner(<AiSettingsScreen />);
    await user.selectOptions(await screen.findByLabelText("Camera"), "cam_backyard");
    expect(await screen.findByText("Needs suspicious activity to be on for this camera.")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Face-obscured indicator" })).toBeDisabled();
    expect(getDb().cameras.find((c) => c.id === "cam_backyard")!.ai_features.suspicious_activity).toBe(false);
  });

  it("lists the zones of the chosen camera (UE-07)", async () => {
    const { user } = await homeowner(<ZonesScreen />);
    await user.selectOptions(await screen.findByLabelText("Camera"), "cam_front_gate");
    const list = (await screen.findByText(/Saved zones and lines · Front gate/)).closest("section")!;
    for (const name of ["Gate approach", "Boundary wall", "Porch", "Street"]) {
      expect(await within(list).findByText(name)).toBeInTheDocument();
    }
    expect(within(list).getByText("Line crossing · in only")).toBeInTheDocument();
  });
});

describe("report download (DR-03)", () => {
  const zero = { person: 0, zone_entry: 0, line_crossing: 0, loitering: 0, face_obscured: 0, fire_smoke: 0 };
  const a: Analytics = {
    time_zone: "Asia/Karachi",
    from: "2026-12-07T19:00:00.000Z",
    to: "2026-12-09T19:00:00.000Z",
    total: 3,
    simulated: 2,
    days: [
      { date: "2026-12-08", total: 0, simulated: 0, by_type: zero },
      { date: "2026-12-09", total: 3, simulated: 2, by_type: { ...zero, person: 2, fire_smoke: 1 } },
    ],
    by_type: { ...zero, person: 2, fire_smoke: 1 },
    by_camera: [
      { camera_id: "c", camera_name: 'Gate, "north"', property_name: "Home", count: 2 },
      { camera_id: null, camera_name: "Old", property_name: "Home", count: 1 },
    ],
    review: { confirmed: 1, false_alarm: 1, unreviewed: 1 },
  };

  it("has the summary, every day, the cameras and the simulated count", () => {
    const csv = analyticsCsv(a, "All cameras").split("\r\n");
    expect(csv).toContain("From,2026-12-08,To,2026-12-09");
    expect(csv).toContain("Time zone,Asia/Karachi");
    expect(csv).toContain("Potential events,3");
    expect(csv).toContain('"Simulated (test data, included)",2');
    expect(csv).toContain("2026-12-08,0,0,0,0,0,0,0,0");
    expect(csv).toContain("2026-12-09,3,2,0,0,0,0,1,2");
    expect(csv).toContain('"Gate, ""north""",Home,2');
    expect(csv).toContain("Old (removed),Home,1");
  });

  it.each([
    ["=HYPERLINK(1)", "'=HYPERLINK(1)"],
    ["+92 300", "'+92 300"],
    ["-1+1", "'-1+1"],
    ["@SUM(A1)", "'@SUM(A1)"],
    ["  =1+1", "'  =1+1"],
    ["\uff1d1+1", "'\uff1d1+1"],
    ["\t=1+1", '"\'\t=1+1"'],
    ["\rname", '"\'\rname"'],
    ['="a,b"', '"\'=""a,b"""'],
    ["Gate = north", "Gate = north"],
    ["گیٹ", "گیٹ"],
  ])("writes the name %j so that no spreadsheet runs it", (name, written) => {
    const csv = analyticsCsv({ ...a, by_camera: [{ camera_id: "c", camera_name: name, property_name: name, count: 3 }] }, name);
    expect(csv).toContain(`Cameras,${written}\r\n`);
    expect(csv.endsWith(`${written},${written},3`)).toBe(true);
  });
});
