import * as Haptics from "expo-haptics";
import { fireEvent, screen, waitFor, within } from "expo-router/testing-library";
import { Alert, type AlertButton } from "react-native";
import type { Camera, LoginResponse } from "@/lib/api/types";
import { mockFetch, SEED_PASSWORDS, updateMockCamera } from "@/mocks/server";
import { renderApp, resetApp } from "./helpers/render-app";

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: "light" },
}));

let token = "";

async function signedIn() {
  const res = await mockFetch("https://mock.test/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "ayesha@example.com", password: SEED_PASSWORDS.homeowner }),
  });
  const body = (await res.json()) as LoginResponse;
  if (body.status !== "ok") throw new Error("expected ok");
  token = body.access_token;
  const secure = jest.requireMock("expo-secure-store") as { __store: Map<string, string> };
  secure.__store.set("sv.access_token", token);
}

/** What the server has saved for a camera right now. */
async function serverCamera(id: string): Promise<Camera> {
  const res = await mockFetch(`https://mock.test/api/v1/cameras/${id}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return (await res.json()) as Camera;
}

/** Answers the next native confirm dialog by pressing the button with this text. */
function answerConfirm(buttonText: string) {
  return jest.spyOn(Alert, "alert").mockImplementationOnce((_title, _message, buttons?: AlertButton[]) => {
    buttons?.find((b) => b.text === buttonText)?.onPress?.();
  });
}

const toggle = async (label: string, value: boolean) =>
  fireEvent(screen.getByLabelText(label), "valueChange", value);

async function openFrontGate() {
  await renderApp("/");
  await fireEvent.press(await screen.findByTestId("camera-cam_front_gate"));
  await screen.findByText("AI detection");
}

beforeEach(async () => {
  resetApp();
  jest.restoreAllMocks();
  (Haptics.impactAsync as jest.Mock).mockClear();
  await signedIn();
});

it("opens a camera from the list and shows its status (CM-04)", async () => {
  await openFrontGate();
  expect(screen).toHavePathname("/cameras/cam_front_gate");
  expect(screen.getByText("Gate · Home")).toBeTruthy();
  expect(screen.getByText("Last seen: now (streaming)")).toBeTruthy();
  expect(screen.getByLabelText("Privacy mode").props.value).toBe(false);
  expect(screen.getByText("Saved securely (hidden)")).toBeTruthy();
  expect(screen.getByText("Not tested")).toBeTruthy();
});

it("explains why a camera is not streaming (CM-10)", async () => {
  updateMockCamera("cam_front_gate", { health: "auth_failed" });
  await openFrontGate();
  expect(screen.getByText(/Wrong password\. The camera rejected the username or password/)).toBeTruthy();
});

it("asks before turning privacy mode on, and does nothing on Cancel (CM-09)", async () => {
  const confirm = answerConfirm("Cancel");
  await openFrontGate();
  await toggle("Privacy mode", true);
  expect(confirm).toHaveBeenCalledWith(
    "Turn on privacy mode?",
    "Live view and AI detection stop for Front gate until you turn privacy mode off.",
    expect.any(Array),
  );
  expect((await serverCamera("cam_front_gate")).privacy_mode).toBe(false);
  expect(screen.getByLabelText("Privacy mode").props.value).toBe(false);
});

it("turns privacy mode on after confirming, and off without asking (CM-09)", async () => {
  answerConfirm("Turn on");
  await openFrontGate();
  await toggle("Privacy mode", true);
  await waitFor(() => expect(screen.getByLabelText("Privacy mode").props.value).toBe(true));
  expect((await serverCamera("cam_front_gate")).privacy_mode).toBe(true);
  expect(screen.getByText("Live view and AI are off while privacy mode is on.")).toBeTruthy();
  expect(screen.getByText(/Privacy mode is on, so AI processing is stopped/)).toBeTruthy();
  expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);

  const confirm = jest.spyOn(Alert, "alert");
  confirm.mockClear();
  await toggle("Privacy mode", false);
  await waitFor(() => expect(screen.getByLabelText("Privacy mode").props.value).toBe(false));
  expect(confirm).not.toHaveBeenCalled();
  expect((await serverCamera("cam_front_gate")).privacy_mode).toBe(false);
});

it("shows privacy mode in the camera list after going back", async () => {
  answerConfirm("Turn on");
  await openFrontGate();
  await toggle("Privacy mode", true);
  await waitFor(() => expect(screen.getByLabelText("Privacy mode").props.value).toBe(true));
  await renderApp("/cameras");
  const card = within(await screen.findByTestId("camera-cam_front_gate"));
  expect(card.getByText("Privacy mode")).toBeTruthy();
});

it("switches off the features that need person tracking, then saves (CM-05)", async () => {
  await openFrontGate();
  const save = () => screen.getByRole("button", { name: "Save AI settings" });
  expect(save().props.accessibilityState.disabled).toBe(true);

  await toggle("Person detection and tracking", false);
  expect(screen.getByLabelText("Potential unauthorized entry").props.value).toBe(false);
  expect(screen.getByLabelText("Suspicious activity").props.value).toBe(false);
  expect(screen.getByLabelText("Potential unauthorized entry").props.disabled).toBe(true);
  expect(screen.getAllByText("Turn on person detection and tracking first.")).toHaveLength(2);
  // Fire and smoke works on its own.
  expect(screen.getByLabelText("Fire and smoke").props.disabled).toBe(false);

  await fireEvent.press(save());
  expect(await screen.findByText("AI settings saved for this camera.")).toBeTruthy();
  expect((await serverCamera("cam_front_gate")).ai_features).toEqual({
    person_tracking: false,
    unauthorized_entry: false,
    suspicious_activity: false,
    fire_smoke: true,
  });
  expect(save().props.accessibilityState.disabled).toBe(true);
});

it("says so when the camera does not exist", async () => {
  await renderApp("/cameras/cam_missing");
  expect(await screen.findByText("Camera not found.")).toBeTruthy();
});

it("never shows an RTSP address or camera credentials", async () => {
  await openFrontGate();
  const secret = /rtsp|192\.168\.|cam-pass|viewer|password:/i;
  expect(screen.queryAllByText(secret)).toEqual([]);
  expect(screen.queryAllByLabelText(secret)).toEqual([]);
});
