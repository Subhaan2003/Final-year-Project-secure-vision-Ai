import { fireEvent, screen, waitFor } from "expo-router/testing-library";
import { Alert, type AlertButton } from "react-native";
import type { LoginResponse } from "@/lib/api/types";
import { mockFetch, SEED_PASSWORDS } from "@/mocks/server";
import { renderApp, resetApp } from "./helpers/render-app";

async function signedInAs(email: string, password: string) {
  const res = await mockFetch("https://mock.test/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  const body = (await res.json()) as LoginResponse;
  if (body.status !== "ok") throw new Error("expected ok");
  const secure = jest.requireMock("expo-secure-store") as { __store: Map<string, string> };
  secure.__store.set("sv.access_token", body.access_token);
}

const signedInHomeowner = () => signedInAs("ayesha@example.com", SEED_PASSWORDS.homeowner);

function answerConfirm(buttonText: string) {
  return jest.spyOn(Alert, "alert").mockImplementationOnce((_t, _m, buttons?: AlertButton[]) => {
    buttons?.find((b) => b.text === buttonText)?.onPress?.();
  });
}

/** A tap on the snapshot at (x, y) in screen points (the snapshot is 320 x 180 at the top-left). */
async function tapCanvas(x: number, y: number) {
  const canvas = screen.getByTestId("zone-canvas");
  await fireEvent(canvas, "responderGrant", { nativeEvent: { pageX: x, pageY: y, locationX: x, locationY: y } });
  await fireEvent(canvas, "responderRelease", { nativeEvent: { pageX: x, pageY: y, locationX: x, locationY: y } });
}

async function openZones() {
  await signedInHomeowner();
  await renderApp("/account/zones");
  await fireEvent.press(await screen.findByRole("radio", { name: "Front gate · Gate" }));
  await screen.findByText("Gate approach");
  await fireEvent(screen.getByTestId("zone-canvas"), "layout", { nativeEvent: { layout: { width: 320, height: 180 } } });
}

beforeEach(() => {
  resetApp();
});

describe("Zones (preview)", () => {
  it("opens from the Account tab and lists each camera's zones", async () => {
    await signedInHomeowner();
    await renderApp("/");
    await screen.findByText("Front gate");
    await fireEvent.press(screen.getByLabelText(/^Account, tab/));
    expect(await screen.findByText("AI setup")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Zones" }));
    // The first camera is chosen at the start, as on the web.
    expect(await screen.findByText("Neighbour's tree")).toBeTruthy();
    expect(screen).toHavePathname("/account/zones");
    await fireEvent.press(screen.getByRole("radio", { name: "Front gate · Gate" }));
    expect(await screen.findByText("Gate approach")).toBeTruthy();
    expect(screen.getByText("Preview")).toBeTruthy();
    expect(screen.getByText("Mark the areas and lines that matter at each camera.")).toBeTruthy();
    expect(screen.getByText("Boundary line · Line crossing · in only")).toBeTruthy();
    expect(screen.getByText("Loitering zone · Loitering ≥ 60 s")).toBeTruthy();
    expect(screen.getByText("Exclusion area · Ignored by the AI")).toBeTruthy();

    expect(screen.queryByText("Neighbour's tree")).toBeNull();
  });

  it("draws a new area by tapping and saves it", async () => {
    await openZones();
    await fireEvent.press(screen.getByRole("button", { name: "New zone" }));
    expect(screen.getByText(/Tap to add points/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add zone" })).toBeDisabled();

    await tapCanvas(32, 18);
    await tapCanvas(96, 18);
    expect(screen.getByRole("button", { name: "Finish shape" })).toBeDisabled();
    await tapCanvas(96, 54);
    await fireEvent.press(screen.getByRole("button", { name: "Finish shape" }));
    expect(screen.getByText("Drag the corners to adjust.")).toBeTruthy();

    // The name is checked by the same rules as on the web.
    await fireEvent.changeText(screen.getByLabelText("Name"), "Porch");
    await fireEvent.press(screen.getByRole("button", { name: "Add zone" }));
    expect(await screen.findByText("This camera already has a zone with this name.")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Name"), "Driveway");
    await fireEvent.press(screen.getByRole("button", { name: "Add zone" }));
    expect(await screen.findByText("Saved “Driveway”.")).toBeTruthy();
    expect(await screen.findByLabelText("Edit Driveway")).toBeTruthy();
    expect(screen.getAllByText("Restricted zone · Zone entry")).toHaveLength(2);
  });

  it("draws a boundary line with a direction", async () => {
    await openZones();
    await fireEvent.press(screen.getByRole("button", { name: "New zone" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Boundary line" }));
    expect(screen.getByText("Tap two points to draw the line.")).toBeTruthy();
    await tapCanvas(10, 150);
    await tapCanvas(300, 150);
    await fireEvent.press(screen.getByRole("radio", { name: "Out only" }));
    await fireEvent.changeText(screen.getByLabelText("Name"), "Footpath");
    await fireEvent.press(screen.getByRole("button", { name: "Add zone" }));
    expect(await screen.findByText("Saved “Footpath”.")).toBeTruthy();
    expect(await screen.findByText("Boundary line · Line crossing · out only")).toBeTruthy();
  });

  it("edits a zone by tapping it on the snapshot, and moves a corner", async () => {
    await openZones();
    // Inside "Gate approach" (the area at the bottom middle of the image).
    await tapCanvas(160, 150);
    expect(screen.getByLabelText("Name").props.value).toBe("Gate approach");
    const canvas = screen.getByTestId("zone-canvas");
    // Drag its first corner (0.36, 0.52) to (0.3, 0.5).
    await fireEvent(canvas, "responderGrant", { nativeEvent: { pageX: 115, pageY: 94, locationX: 115, locationY: 94 } });
    await fireEvent(canvas, "responderMove", { nativeEvent: { pageX: 96, pageY: 90 } });
    await fireEvent(canvas, "responderRelease", { nativeEvent: { pageX: 96, pageY: 90 } });
    await fireEvent.changeText(screen.getByLabelText("Name"), "Gate path");
    await fireEvent.press(screen.getByRole("button", { name: "Save zone" }));
    expect(await screen.findByText("Saved “Gate path”.")).toBeTruthy();

    const res = await mockFetch("https://mock.test/api/v1/zones?camera_id=cam_front_gate", {
      headers: { Authorization: `Bearer ${(jest.requireMock("expo-secure-store") as { __store: Map<string, string> }).__store.get("sv.access_token")}` },
    });
    const { items } = (await res.json()) as { items: { name: string; points: number[][] }[] };
    expect(items[0]).toMatchObject({ name: "Gate path", points: [[0.3, 0.5], [0.64, 0.52], [0.76, 0.95], [0.24, 0.95]] });
  });

  it("deletes a zone after confirmation", async () => {
    await openZones();
    const confirm = answerConfirm("Delete zone");
    await fireEvent.press(screen.getByLabelText("Delete Porch"));
    expect(confirm).toHaveBeenCalledWith(
      "Delete “Porch”?",
      "The AI stops using this zone. Past events keep their zone name.",
      expect.any(Array),
    );
    expect(await screen.findByText("Deleted “Porch”.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByLabelText("Edit Porch")).toBeNull());
  });

  it("shows the live view with the zones on top", async () => {
    await openZones();
    await fireEvent.press(screen.getByRole("radio", { name: "Live view with zones" }));
    expect(await screen.findByText("Show zones on the live view")).toBeTruthy();
    expect(screen.getByTestId("live-cam_front_gate")).toBeTruthy();
    expect(screen.getByText("Exclusion area")).toBeTruthy();
  });
});

describe("AI settings (preview)", () => {
  it("shows the pipeline status and saves the sensitivity", async () => {
    await signedInHomeowner();
    await renderApp("/account/ai-settings");
    await fireEvent.press(await screen.findByRole("radio", { name: "Front gate" }));
    expect(
      await screen.findByText("No machine has reported AI for this camera, so no video is analysed yet."),
    ).toBeTruthy();
    expect(screen.getByText("Preview")).toBeTruthy();
    expect(screen.getByLabelText("Status: Not set up")).toBeTruthy();
    // No machine reported, so there is no "Since …" line.
    expect(screen.queryByText(/reported by the on-premises machine/)).toBeNull();
    expect(screen.getByText("No face recognition. No biometric identification.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save settings" })).toBeDisabled();

    await fireEvent.press(screen.getByRole("radio", { name: /^High\./ }));
    await fireEvent.press(screen.getByRole("button", { name: "Save settings" }));
    expect(
      await screen.findByText("Saved. The on-premises machine uses the new settings within a minute."),
    ).toBeTruthy();
  });

  it("needs suspicious activity on for the face-obscured indicator", async () => {
    await signedInHomeowner();
    await renderApp("/account/ai-settings");
    // Backyard (the first camera) has suspicious activity off.
    expect(await screen.findByText("Needs suspicious activity to be on for this camera.")).toBeTruthy();
    expect(screen.getByLabelText("Face-obscured indicator")).toBeDisabled();
  });
});

describe("preview screens and roles", () => {
  it("are for Homeowners only", async () => {
    await signedInAs("admin@securevision.test", SEED_PASSWORDS.admin);
    await renderApp("/");
    await screen.findByText("Ayesha Khan");
    await fireEvent.press(screen.getByLabelText(/^Account, tab/));
    await screen.findByText("Sign out");
    expect(screen.queryByText("AI setup")).toBeNull();

    await renderApp("/account/ai-settings");
    await waitFor(() => expect(screen).toHavePathname("/homeowners"));
  });
});
