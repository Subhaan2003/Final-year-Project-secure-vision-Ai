import { act, fireEvent, screen, waitFor, within } from "expo-router/testing-library";
import type { LoginResponse } from "@/lib/api/types";
import { formatRelative } from "@/lib/format";
import { queryClient } from "@/lib/query";
import { mockFetch, SEED_PASSWORDS, SEED_TOTP_SECRET, updateMockCamera } from "@/mocks/server";
import { totpAt } from "@/mocks/totp";
import { renderApp, resetApp } from "./helpers/render-app";

async function post(path: string, body: unknown): Promise<unknown> {
  const res = await mockFetch(`https://mock.test/api/v1${path}`, { method: "POST", body: JSON.stringify(body) });
  return res.json();
}

/** A session saved on the phone, so the app opens straight on the camera list. */
async function signedInAs(email: string, password: string) {
  let body = (await post("/auth/login", { email, password })) as LoginResponse | { access_token: string };
  if ("status" in body && body.status === "totp_required") {
    body = (await post("/auth/login/totp", {
      mfa_token: body.mfa_token,
      code: totpAt(SEED_TOTP_SECRET, Date.now()),
    })) as { access_token: string };
  }
  if (!("access_token" in body)) throw new Error("expected a token");
  const secure = jest.requireMock("expo-secure-store") as { __store: Map<string, string> };
  secure.__store.set("sv.access_token", body.access_token);
}

const card = (id: string) => within(screen.getByTestId(`camera-${id}`));

beforeEach(async () => {
  resetApp();
  await signedInAs("ayesha@example.com", SEED_PASSWORDS.homeowner);
});

it("lists the Homeowner's cameras with location, property and status (CM-04, CM-07)", async () => {
  await renderApp("/");
  expect(await screen.findByText("Front gate")).toBeTruthy();
  expect(screen).toHavePathname("/cameras");
  expect(screen.getByText("2 cameras · 2 online")).toBeTruthy();
  expect(card("cam_front_gate").getByText("Gate · Home")).toBeTruthy();
  expect(card("cam_backyard").getByText("Lawn · Home")).toBeTruthy();
  expect(card("cam_front_gate").getByText("Online")).toBeTruthy();
  expect(card("cam_front_gate").getByText("Last seen: now (streaming)")).toBeTruthy();
  // Nothing is wrong, so no warning.
  expect(screen.queryByText(/not streaming/)).toBeNull();
});

it("shows why a camera is not streaming and when it was last seen (CM-10)", async () => {
  const stoppedAt = Date.now() - 12 * 60_000;
  updateMockCamera("cam_front_gate", { health: "no_response", health_changed_at: stoppedAt });
  updateMockCamera("cam_backyard", { health: "auth_failed" });
  await renderApp("/");
  await screen.findByText("Front gate");

  const gate = card("cam_front_gate");
  expect(gate.getByText("Offline")).toBeTruthy();
  expect(gate.getByText("No response")).toBeTruthy();
  expect(gate.getByText(/not answering/)).toBeTruthy();
  expect(gate.getByText(`Last seen ${formatRelative(new Date(stoppedAt).toISOString())}`)).toBeTruthy();

  const backyard = card("cam_backyard");
  expect(backyard.getByText("Error")).toBeTruthy();
  expect(backyard.getByText("Wrong password")).toBeTruthy();

  expect(screen.getByText("2 cameras · 0 online")).toBeTruthy();
  expect(screen.getByText(/Backyard, Front gate are not streaming/)).toBeTruthy();
});

it("shows privacy mode instead of a status, and does not ask for attention (CM-09)", async () => {
  updateMockCamera("cam_backyard", { privacy_mode: true });
  await renderApp("/");
  await screen.findByText("Front gate");
  const backyard = card("cam_backyard");
  expect(backyard.getByText("Privacy mode")).toBeTruthy();
  expect(backyard.getByText("Live view and AI are off while privacy mode is on.")).toBeTruthy();
  expect(screen.getByText("2 cameras · 1 online")).toBeTruthy();
  expect(screen.queryByText(/not streaming/)).toBeNull();
});

it("filters cameras by status", async () => {
  updateMockCamera("cam_front_gate", { health: "no_response" });
  await renderApp("/");
  await screen.findByText("Front gate");

  await fireEvent.press(screen.getByRole("radio", { name: "Offline, 1" }));
  expect(screen.getByText("Front gate")).toBeTruthy();
  expect(screen.queryByText("Backyard")).toBeNull();

  await fireEvent.press(screen.getByRole("radio", { name: "Error, 0" }));
  expect(screen.getByText("No cameras match this filter.")).toBeTruthy();

  await fireEvent.press(screen.getByRole("radio", { name: "All, 2" }));
  expect(screen.getByText("Backyard")).toBeTruthy();
});

it("picks up a status change when pulled down to refresh", async () => {
  await renderApp("/");
  await screen.findByText("Front gate");
  expect(card("cam_front_gate").queryByText("Offline")).toBeNull();

  updateMockCamera("cam_front_gate", { health: "no_response" });
  const list = screen.getByTestId("cameras-list");
  await act(async () => {
    await list.props.refreshControl.props.onRefresh();
  });
  await waitFor(() => expect(card("cam_front_gate").getByText("Offline")).toBeTruthy());
});

it("invites a Homeowner without cameras to add one", async () => {
  resetApp();
  await signedInAs("bilal@example.com", SEED_PASSWORDS.homeowner);
  await renderApp("/");
  expect(await screen.findByText("No cameras yet")).toBeTruthy();
  expect(screen.getByText("Connect an IP or RTSP camera to start monitoring.")).toBeTruthy();
  expect(screen.getByText("Add your first camera")).toBeTruthy();
  // No filters or counts for an empty list.
  expect(screen.queryByRole("radio", { name: /All/ })).toBeNull();
});

it("never shows an RTSP address or camera credentials", async () => {
  await renderApp("/");
  await screen.findByText("Front gate");
  const secret = /rtsp|192\.168\.|cam-pass|viewer|password:/i;
  expect(screen.queryAllByText(secret)).toEqual([]);
  expect(screen.queryAllByLabelText(secret)).toEqual([]);
});

it("forgets the cameras on sign-out", async () => {
  await renderApp("/");
  await screen.findByText("Front gate");
  await fireEvent.press(screen.getByLabelText(/^Account, tab/));
  await fireEvent.press(await screen.findByText("Sign out"));
  expect(await screen.findByText("You have signed out.")).toBeTruthy();
  expect(queryClient.getQueryData(["cameras"])).toBeUndefined();
});
