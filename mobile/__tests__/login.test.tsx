import { fireEvent, screen } from "expo-router/testing-library";
import { SEED_PASSWORDS } from "@/mocks/server";
import { renderApp, resetApp, savedToken } from "./helpers/render-app";

async function signIn(email: string, password: string) {
  await fireEvent.changeText(screen.getByLabelText("Email"), email);
  await fireEvent.changeText(screen.getByLabelText("Password"), password);
  await fireEvent.press(screen.getByText("Sign in"));
}

beforeEach(resetApp);

it("sends a signed-out user to the sign-in screen", async () => {
  await renderApp("/");
  expect(await screen.findByText("Welcome back")).toBeTruthy();
  expect(screen).toHavePathname("/login");
});

it("asks for both fields before calling the server", async () => {
  await renderApp("/login");
  await fireEvent.press(await screen.findByText("Sign in"));
  expect(await screen.findByText("Enter your email.")).toBeTruthy();
  expect(screen.getByText("Enter your password.")).toBeTruthy();
});

it("shows one message for a wrong password", async () => {
  await renderApp("/login");
  await screen.findByText("Welcome back");
  await signIn("ayesha@example.com", "Wrong1234");
  expect(await screen.findByText("Email or password is incorrect.")).toBeTruthy();
  expect(screen).toHavePathname("/login");
});

it("signs in, keeps the token in secure storage and opens the camera list", async () => {
  await renderApp("/login");
  await screen.findByText("Welcome back");
  await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
  expect(await screen.findByText("Front gate")).toBeTruthy();
  expect(screen).toHavePathname("/cameras");
  expect(savedToken()).toBeTruthy();
});

it("tells a deactivated Homeowner to contact the administrator", async () => {
  await renderApp("/login");
  await screen.findByText("Welcome back");
  await signIn("sara@example.com", SEED_PASSWORDS.homeowner);
  expect(
    await screen.findByText("This account has been deactivated. Please contact the administrator."),
  ).toBeTruthy();
});

it("signs out and says so", async () => {
  await renderApp("/login");
  await screen.findByText("Welcome back");
  await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
  await screen.findByText("Front gate");
  await fireEvent.press(screen.getByLabelText(/^Account, tab/));
  await fireEvent.press(await screen.findByText("Sign out"));
  expect(await screen.findByText("You have signed out.")).toBeTruthy();
  expect(screen).toHavePathname("/login");
  expect(savedToken()).toBeUndefined();
});

it("keeps signed-out users away from the app screens", async () => {
  await renderApp("/cameras");
  expect(await screen.findByText("Welcome back")).toBeTruthy();
  expect(screen).toHavePathname("/login");
});
