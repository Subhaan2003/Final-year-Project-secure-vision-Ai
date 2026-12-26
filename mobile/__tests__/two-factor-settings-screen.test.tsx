import * as Linking from "expo-linking";
import { fireEvent, screen } from "expo-router/testing-library";
import type { LoginResponse } from "@/lib/api/types";
import { clock, mockFetch, SEED_PASSWORDS, SEED_TOTP_SECRET } from "@/mocks/server";
import { totpAt } from "@/mocks/totp";
import { NO_AUTHENTICATOR_MESSAGE } from "@/features/account/two-factor-settings";
import { renderApp, resetApp } from "./helpers/render-app";

jest.mock("expo-linking", () => ({
  ...jest.requireActual("expo-linking"),
  openURL: jest.fn(async () => true),
}));

const openURL = Linking.openURL as jest.Mock;
let now = Date.now();

async function signedIn(email: string) {
  const res = await mockFetch("https://mock.test/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password: SEED_PASSWORDS.homeowner }),
  });
  let body = (await res.json()) as LoginResponse;
  if (body.status === "totp_required") {
    const second = await mockFetch("https://mock.test/api/v1/auth/login/totp", {
      method: "POST",
      body: JSON.stringify({ mfa_token: body.mfa_token, code: totpAt(SEED_TOTP_SECRET, now) }),
    });
    body = (await second.json()) as LoginResponse;
  }
  if (body.status !== "ok") throw new Error("expected ok");
  const secure = jest.requireMock("expo-secure-store") as { __store: Map<string, string> };
  secure.__store.set("sv.access_token", body.access_token);
}

const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);

beforeEach(() => {
  resetApp();
  now = Date.now();
  clock.now = () => now;
  openURL.mockClear();
  openURL.mockImplementation(async () => true);
});

it("opens from the Account screen", async () => {
  await signedIn("ayesha@example.com");
  await renderApp("/account");
  await fireEvent.press(await screen.findByRole("button", { name: "Two-factor authentication" }));
  expect(await screen.findByText("Set up two-factor authentication")).toBeTruthy();
  expect(screen).toHavePathname("/account/security");
  expect(screen.getByLabelText("Status: Off")).toBeTruthy();
  expect(screen.queryByText(/turned on or off in the web app/)).toBeNull();
});

it("sets up 2FA with the authenticator link or the key, then turns it on", async () => {
  await signedIn("ayesha@example.com");
  await renderApp("/account/security");
  await fireEvent.press(await screen.findByText("Set up two-factor authentication"));
  const key = await screen.findByText(/^[A-Z2-7]{32}$/);
  const secret = String(key.props.children);

  await fireEvent.press(screen.getByText("Open in authenticator app"));
  expect(openURL).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^otpauth://totp/.*secret=${secret}`)));

  await type("Code from the app", "12");
  await fireEvent.press(screen.getByRole("button", { name: "Turn on" }));
  expect(await screen.findByText("Enter the 6-digit code from your authenticator app.")).toBeTruthy();

  const wrong = totpAt(secret, now) === "000000" ? "111111" : "000000";
  await type("Code from the app", wrong);
  await fireEvent.press(screen.getByRole("button", { name: "Turn on" }));
  expect(await screen.findByText("The code is not correct. Check the time on your phone and try again.")).toBeTruthy();

  await type("Code from the app", totpAt(secret, now));
  await fireEvent.press(screen.getByRole("button", { name: "Turn on" }));
  expect(await screen.findByText("Two-factor authentication is now on.")).toBeTruthy();
  expect(screen.getByLabelText("Status: On")).toBeTruthy();
  // The key is gone once setup is finished.
  expect(screen.queryByText(secret)).toBeNull();

  await renderApp("/account");
  expect(await screen.findByText("On")).toBeTruthy();
});

it("explains when no authenticator app opens", async () => {
  openURL.mockImplementation(async () => {
    throw new Error("No app");
  });
  await signedIn("ayesha@example.com");
  await renderApp("/account/security");
  await fireEvent.press(await screen.findByText("Set up two-factor authentication"));
  await fireEvent.press(await screen.findByText("Open in authenticator app"));
  expect(await screen.findByText(NO_AUTHENTICATOR_MESSAGE)).toBeTruthy();
});

it("forgets the key when setup is cancelled", async () => {
  await signedIn("ayesha@example.com");
  await renderApp("/account/security");
  await fireEvent.press(await screen.findByText("Set up two-factor authentication"));
  const secret = String((await screen.findByText(/^[A-Z2-7]{32}$/)).props.children);
  await fireEvent.press(screen.getByText("Cancel"));
  expect(screen.queryByText(secret)).toBeNull();
  expect(screen.getByLabelText("Status: Off")).toBeTruthy();
});

it("turns 2FA off with the password and a current code", async () => {
  await signedIn("bilal@example.com");
  await renderApp("/account/security");
  await fireEvent.press(await screen.findByText("Turn off two-factor authentication"));
  expect(
    screen.getByText("To turn off two-factor authentication, confirm your password and a current code."),
  ).toBeTruthy();

  await type("Password", "not-my-password");
  await type("Code from the app", "000000");
  await fireEvent.press(screen.getByRole("button", { name: "Turn off" }));
  expect(await screen.findByText("Your password is not correct.")).toBeTruthy();

  await type("Password", SEED_PASSWORDS.homeowner);
  await type("Code from the app", totpAt(SEED_TOTP_SECRET, now));
  await fireEvent.press(screen.getByRole("button", { name: "Turn off" }));
  expect(await screen.findByText("Two-factor authentication is now off.")).toBeTruthy();
  expect(screen.getByLabelText("Status: Off")).toBeTruthy();
  expect(screen.getByText("Set up two-factor authentication")).toBeTruthy();
});
