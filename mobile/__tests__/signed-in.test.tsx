import AsyncStorage from "@react-native-async-storage/async-storage";
import { fireEvent, screen, waitFor } from "expo-router/testing-library";
import type { LoginResponse } from "@/lib/api/types";
import { clock, mockFetch, SEED_PASSWORDS } from "@/mocks/server";
import { THEME_STORAGE_KEY } from "@/theme/theme";
import { renderApp, resetApp } from "./helpers/render-app";

/** The Account tab in the bottom tab bar. */
async function openAccountTab() {
  await screen.findByText("Front gate");
  await fireEvent.press(screen.getByLabelText(/^Account, tab/));
}

async function signIn(email: string, password: string) {
  await screen.findByText("Welcome back");
  await fireEvent.changeText(screen.getByLabelText("Email"), email);
  await fireEvent.changeText(screen.getByLabelText("Password"), password);
  await fireEvent.press(screen.getByText("Sign in"));
}

/** A session saved on the phone by an earlier app start. */
async function saveSessionFor(email: string, password: string) {
  const res = await mockFetch("https://mock.test/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  const body = (await res.json()) as LoginResponse;
  if (body.status !== "ok") throw new Error("expected ok");
  const secure = jest.requireMock("expo-secure-store") as { __store: Map<string, string> };
  secure.__store.set("sv.access_token", body.access_token);
}

beforeEach(async () => {
  resetApp();
  await AsyncStorage.clear();
});

it("shows the Homeowner's account", async () => {
  await renderApp("/login");
  await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
  await openAccountTab();
  expect(await screen.findByText("Ayesha Khan")).toBeTruthy();
  expect(screen).toHavePathname("/account");
  expect(screen.getByText("ayesha@example.com")).toBeTruthy();
  expect(screen.getByText("+92 300 1234567")).toBeTruthy();
  expect(screen.getByText("Off")).toBeTruthy();
});

it("changes and remembers the theme", async () => {
  await renderApp("/login");
  await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
  await openAccountTab();
  await fireEvent.press(await screen.findByText("Dark"));
  await waitFor(() =>
    expect(screen.getByRole("radio", { name: "Dark" }).props.accessibilityState.checked).toBe(true),
  );
  // Saved straight away when the choice is made.
  expect(await AsyncStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
});

it("opens the Administrator's own tabs after sign-in (UP-03)", async () => {
  await renderApp("/login");
  await signIn("admin@securevision.test", SEED_PASSWORDS.admin);
  expect(await screen.findByText("Ayesha Khan")).toBeTruthy();
  expect(screen).toHavePathname("/homeowners");
  expect(screen.getByLabelText(/^Homeowners, tab/)).toBeTruthy();
  expect(screen.getByLabelText(/^Audit log, tab/)).toBeTruthy();
  expect(screen.queryByLabelText(/^Cameras, tab/)).toBeNull();
  await fireEvent.press(screen.getByLabelText(/^Account, tab/));
  await fireEvent.press(await screen.findByText("Sign out"));
  expect(await screen.findByText("You have signed out.")).toBeTruthy();
});

it("reuses a saved session when the app starts again", async () => {
  await saveSessionFor("ayesha@example.com", SEED_PASSWORDS.homeowner);
  await renderApp("/");
  expect(await screen.findByText("Front gate")).toBeTruthy();
  expect(screen).toHavePathname("/cameras");
});

it("asks to sign in again when the saved session has ended", async () => {
  await saveSessionFor("ayesha@example.com", SEED_PASSWORDS.homeowner);
  const start = Date.now();
  clock.now = () => start + 15 * 60_000;
  await renderApp("/");
  expect(await screen.findByText("Welcome back")).toBeTruthy();
  expect(screen).toHavePathname("/login");
});
