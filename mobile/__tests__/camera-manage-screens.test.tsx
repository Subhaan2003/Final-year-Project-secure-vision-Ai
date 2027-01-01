import * as Haptics from "expo-haptics";
import { fireEvent, screen, within } from "expo-router/testing-library";
import { Alert, type AlertButton } from "react-native";
import type { LoginResponse } from "@/lib/api/types";
import { clock, mockFetch, SEED_PASSWORDS, SIMULATED_TEST_MS } from "@/mocks/server";
import { renderApp, resetApp } from "./helpers/render-app";

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: "light" },
}));

let now = Date.now();

async function signedIn() {
  const res = await mockFetch("https://mock.test/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "ayesha@example.com", password: SEED_PASSWORDS.homeowner }),
  });
  const body = (await res.json()) as LoginResponse;
  if (body.status !== "ok") throw new Error("expected ok");
  const secure = jest.requireMock("expo-secure-store") as { __store: Map<string, string> };
  secure.__store.set("sv.access_token", body.access_token);
}

function answerConfirm(buttonText: string) {
  return jest.spyOn(Alert, "alert").mockImplementationOnce((_title, _message, buttons?: AlertButton[]) => {
    buttons?.find((b) => b.text === buttonText)?.onPress?.();
  });
}

const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);

/** The secret values typed in these tests must never be on screen afterwards. */
function expectNoSecretsShown() {
  const secret = /s3cret-pass|192\.168\.1\.50|new-pass|192\.168\.1\.30|cam-pass/;
  expect(screen.queryAllByText(secret)).toEqual([]);
  expect(screen.queryAllByDisplayValue(secret)).toEqual([]);
}

async function fillConnection(rtsp: string, user: string, password: string) {
  await type("RTSP address", rtsp);
  await type("Camera username", user);
  await type("Camera password", password);
}

async function openFrontGate() {
  await renderApp("/cameras/cam_front_gate");
  await screen.findByText("AI detection");
}

beforeEach(async () => {
  resetApp();
  now = Date.now();
  clock.now = () => now;
  await signedIn();
});

describe("add a camera (CM-01, CM-07, CM-08)", () => {
  it("adds a camera from the camera list and opens it", async () => {
    await renderApp("/");
    await fireEvent.press(await screen.findByLabelText("Add camera"));
    await screen.findByText("Connect an IP camera at one of your properties.");
    expect(screen).toHavePathname("/cameras/new");
    expect(
      screen.getByText(
        "The RTSP address, username and password are sent once to the server and stored encrypted. They are never shown again — to change them, replace them.",
      ),
    ).toBeTruthy();

    await fireEvent.press(screen.getByRole("radio", { name: "Parents' house — Lahore" }));
    await type("Camera name", "Porch cam");
    await fireEvent.press(screen.getByRole("button", { name: "Porch" }));
    expect(screen.getByLabelText("Location").props.value).toBe("Porch");
    await fillConnection("rtsp://192.168.1.50:554/stream1", "admin", "s3cret-pass");
    expect(screen.getByLabelText("Camera password").props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByRole("button", { name: "Add camera" }));

    expect(await screen.findByText("Camera added.")).toBeTruthy();
    expect(screen.getByText("Porch · Parents' house")).toBeTruthy();
    expect(screen.getByText("Saved securely (hidden)")).toBeTruthy();
    expectNoSecretsShown();
  });

  it("checks the fields with the web's messages", async () => {
    await renderApp("/cameras/new");
    await fireEvent.press(await screen.findByRole("button", { name: "Add camera" }));
    expect(await screen.findByText("Choose the property where this camera is installed.")).toBeTruthy();
    expect(screen.getByText("Enter a camera name (at least 2 characters), e.g. “Front gate”.")).toBeTruthy();
    expect(screen.getByText("Enter the camera's RTSP address.")).toBeTruthy();
    expect(screen.getByText("Enter the camera's username.")).toBeTruthy();
    expect(screen.getByText("Enter the camera's password.")).toBeTruthy();

    await type("RTSP address", "rtsp://admin:1234@192.168.1.60/stream");
    await fireEvent.press(screen.getByRole("button", { name: "Add camera" }));
    expect(
      await screen.findByText("Remove the username and password from the address and enter them in their own fields."),
    ).toBeTruthy();
  });

  it("refuses the same stream at one property and says which camera has it", async () => {
    await renderApp("/cameras/new?property_id=prp_ayesha_home");
    await screen.findByText("Connect an IP camera at one of your properties.");
    expect(screen.getByRole("radio", { name: "Home — Lahore" }).props.accessibilityState.checked).toBe(true);
    await type("Camera name", "Gate again");
    await fillConnection("rtsp://192.168.1.20/stream1", "viewer", "x-pass-1");
    await fireEvent.press(screen.getByRole("button", { name: "Add camera" }));
    const message = "This stream is already added as “Front gate” at Home. Nothing was saved.";
    // At the top of the form and under the address field.
    expect(await screen.findAllByText(message)).toHaveLength(2);
  });

  it("starts from a property with that property chosen", async () => {
    await renderApp("/account/properties/prp_ayesha_parents");
    await fireEvent.press(await screen.findByText("Add your first camera"));
    await screen.findByText("Connect an IP camera at one of your properties.");
    expect(screen.getByRole("radio", { name: "Parents' house — Lahore" }).props.accessibilityState.checked).toBe(
      true,
    );
  });
});

describe("edit, test and remove (CM-02, CM-03, CM-06)", () => {
  it("edits the name, location and property", async () => {
    await openFrontGate();
    await fireEvent.press(screen.getByText("Edit camera"));
    expect(screen.getByLabelText("Camera name").props.value).toBe("Front gate");
    await type("Camera name", "Main gate");
    await type("Location", "Driveway");
    await fireEvent.press(await screen.findByRole("radio", { name: "Parents' house — Lahore" }));
    await fireEvent.press(screen.getByText("Save changes"));
    expect(await screen.findByText("Changes saved.")).toBeTruthy();
    expect(screen.getByText("Driveway · Parents' house")).toBeTruthy();
    expect(screen.getAllByText("Main gate").length).toBeGreaterThan(0);
  });

  it("replaces the connection details only after the on-premises machine's test", async () => {
    await openFrontGate();
    await fireEvent.press(screen.getByText("Update connection details"));
    // Saved details are never shown: the fields start empty.
    expect(screen.getByLabelText("RTSP address").props.value).toBe("");
    expect(screen.getByLabelText("Camera username").props.value).toBe("");
    expect(screen.getByLabelText("Camera password").props.value).toBe("");
    await fillConnection("rtsp://192.168.1.30:554/main", "viewer2", "new-pass");
    await fireEvent.press(screen.getByText("Test and save"));
    expect(
      await screen.findByText(
        "Testing new connection details. The on-premises machine is testing the new connection details…",
      ),
    ).toBeTruthy();
    expectNoSecretsShown();

    now += SIMULATED_TEST_MS;
    expect(
      await screen.findByText(
        "Connection details updated. The new connection details passed the test and are now in use.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Connected")).toBeTruthy();
  });

  it("clears typed connection details on cancel", async () => {
    await openFrontGate();
    await fireEvent.press(screen.getByText("Update connection details"));
    await fillConnection("rtsp://192.168.1.30:554/main", "viewer2", "new-pass");
    await fireEvent.press(screen.getByText("Cancel"));
    await fireEvent.press(await screen.findByText("Update connection details"));
    expect(screen.getByLabelText("Camera password").props.value).toBe("");
    expectNoSecretsShown();
  });

  it("tests the connection and shows the result", async () => {
    await openFrontGate();
    expect(screen.getByText("Not tested")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Test connection" }));
    expect(await screen.findByText("Waiting for the on-premises machine to test the camera…")).toBeTruthy();
    now += SIMULATED_TEST_MS;
    expect(await screen.findByText("The on-premises machine connected to the camera stream.")).toBeTruthy();
    expect(screen.getByText("Connected")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Test again" })).toBeTruthy();
  });

  it("removes a camera after asking", async () => {
    await renderApp("/");
    await fireEvent.press(await screen.findByTestId("camera-cam_backyard"));
    await screen.findByText("AI detection");
    const confirm = answerConfirm("Remove");
    await fireEvent.press(screen.getByRole("button", { name: "Remove camera" }));
    expect(confirm).toHaveBeenCalledWith(
      "Remove Backyard?",
      "This cannot be undone. You can add the camera again later.",
      expect.any(Array),
    );
    expect(await screen.findByText("Camera removed.")).toBeTruthy();
    expect(screen).toHavePathname("/cameras");
    expect(screen.queryByTestId("camera-cam_backyard")).toBeNull();
    expect(within(screen.getByTestId("cameras-list")).getByText("Front gate")).toBeTruthy();
    expect(Haptics.impactAsync).toHaveBeenCalled();
  });

  it("keeps the camera when removal is cancelled", async () => {
    await openFrontGate();
    answerConfirm("Cancel");
    await fireEvent.press(screen.getByRole("button", { name: "Remove camera" }));
    expect(screen.getByText("AI detection")).toBeTruthy();
    expect(screen.queryByText("Camera removed.")).toBeNull();
  });
});
