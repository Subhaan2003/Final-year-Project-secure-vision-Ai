import { fireEvent, screen, waitFor, within } from "expo-router/testing-library";
import * as authApi from "@/lib/api/auth";
import * as liveApi from "@/lib/api/live";
import type { LoginResponse, MeResponse } from "@/lib/api/types";
import { clock, mockFetch, SEED_PASSWORDS, updateMockCamera } from "@/mocks/server";
import { renderApp, resetApp } from "./helpers/render-app";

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

const tile = (id: string) => within(screen.getByTestId(`live-${id}`));

async function openLiveTab() {
  await renderApp("/");
  await screen.findByText("Front gate");
  await fireEvent.press(screen.getByLabelText(/^Live, tab/));
  await screen.findByText("A live view of your cameras. Audio is off.");
}

beforeEach(async () => {
  resetApp();
  jest.restoreAllMocks();
  await signedIn();
});

it("shows every camera live in a 2x2 grid with the demo picture (LM-01, LM-02)", async () => {
  await openLiveTab();
  await waitFor(() => expect(tile("cam_front_gate").getByText("Live")).toBeTruthy());
  await waitFor(() => expect(tile("cam_backyard").getByText("Live")).toBeTruthy());
  expect(screen.getAllByText("Demo video")).toHaveLength(2);
  expect(screen.getByRole("radio", { name: "2 × 2" }).props.accessibilityState.checked).toBe(true);
  expect(screen.getByText("Showing 1–2 of 2 cameras")).toBeTruthy();
});

it("shows an offline camera without affecting the other feed (LM-05)", async () => {
  updateMockCamera("cam_backyard", { health: "no_response" });
  await openLiveTab();
  await waitFor(() => expect(tile("cam_backyard").getByText("Camera offline")).toBeTruthy());
  await waitFor(() => expect(tile("cam_front_gate").getByText("Live")).toBeTruthy());
});

it("never asks for a stream for a camera in privacy mode (CM-09)", async () => {
  const start = jest.spyOn(liveApi, "startStreamSession");
  updateMockCamera("cam_backyard", { privacy_mode: true });
  await openLiveTab();
  expect(await tile("cam_backyard").findByText("Privacy mode is on")).toBeTruthy();
  await waitFor(() => expect(tile("cam_front_gate").getByText("Live")).toBeTruthy());
  expect(start.mock.calls.map(([id]) => id)).not.toContain("cam_backyard");
});

it("filters cameras that are not live", async () => {
  updateMockCamera("cam_backyard", { health: "no_response" });
  await openLiveTab();
  await fireEvent.press(screen.getByRole("radio", { name: "Not live (1)" }));
  expect(screen.queryByTestId("live-cam_front_gate")).toBeNull();
  expect(screen.getByTestId("live-cam_backyard")).toBeTruthy();
});

it("switches to 1x1 with pages, and saves the layout on the account (LM-06)", async () => {
  const save = jest.spyOn(authApi, "updatePreferences");
  await openLiveTab();
  await fireEvent.press(screen.getByRole("radio", { name: "1 × 1" }));
  expect(save).toHaveBeenCalledWith({ live_layout: "1x1" });
  await save.mock.results[0].value;
  expect(await screen.findByText("Showing 1–1 of 2 cameras")).toBeTruthy();
  expect(screen.getByTestId("live-cam_backyard")).toBeTruthy();
  expect(screen.queryByTestId("live-cam_front_gate")).toBeNull();

  await fireEvent.press(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByText("Showing 2–2 of 2 cameras")).toBeTruthy();
  expect(screen.getByTestId("live-cam_front_gate")).toBeTruthy();

  const res = await mockFetch("https://mock.test/api/v1/me", { headers: { Authorization: `Bearer ${token}` } });
  expect(((await res.json()) as MeResponse).preferences.live_layout).toBe("1x1");
});

it("opens a feed full screen without the tab bar and closes it again (LM-07)", async () => {
  await openLiveTab();
  await fireEvent.press(screen.getByLabelText("Full screen: Front gate"));
  expect(await screen.findByLabelText("Exit full screen: Front gate")).toBeTruthy();
  expect(screen).toHavePathname("/watch/cam_front_gate");
  await waitFor(() => expect(tile("cam_front_gate").getByText("Live")).toBeTruthy());
  await fireEvent.press(screen.getByLabelText("Exit full screen: Front gate"));
  await waitFor(() => expect(screen).toHavePathname("/live"));
});

it("opens live view from the camera's page, except in privacy mode", async () => {
  updateMockCamera("cam_backyard", { privacy_mode: true });
  await renderApp("/cameras/cam_front_gate");
  await fireEvent.press(await screen.findByText("Open live view"));
  await waitFor(() => expect(screen).toHavePathname("/watch/cam_front_gate"));

  await renderApp("/cameras/cam_backyard");
  await screen.findByText("AI detection");
  expect(screen.queryByText("Open live view")).toBeNull();
});

it("gets a new token by itself when the 5-minute token runs out (LM-04)", async () => {
  const start = jest.spyOn(liveApi, "startStreamSession");
  await renderApp("/watch/cam_front_gate");
  await waitFor(() => expect(tile("cam_front_gate").getByText("Live")).toBeTruthy());
  expect(start).toHaveBeenCalledTimes(1);
  // Six minutes later the gateway refuses the old token; the player asks for a new one.
  const later = Date.now() + 6 * 60_000;
  clock.now = () => later;
  await waitFor(() => expect(start).toHaveBeenCalledTimes(2), { timeout: 6000 });
  await waitFor(() => expect(tile("cam_front_gate").getByText("Live")).toBeTruthy());
  expect(tile("cam_front_gate").queryByText("Not allowed")).toBeNull();
});

it("says so when the camera to watch does not exist", async () => {
  await renderApp("/watch/cam_missing");
  expect(await screen.findByText("Camera not found.")).toBeTruthy();
});

it("never shows an RTSP address or camera credentials", async () => {
  await openLiveTab();
  await waitFor(() => expect(screen.getAllByText("Demo video")).toHaveLength(2));
  const secret = /rtsp|192\.168\.|cam-pass|viewer|password:/i;
  expect(screen.queryAllByText(secret)).toEqual([]);
  expect(screen.queryAllByLabelText(secret)).toEqual([]);
});
