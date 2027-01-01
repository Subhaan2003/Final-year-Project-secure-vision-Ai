import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { AccountLocked } from "@/features/auth/account-locked";
import { ThemeProvider } from "@/theme/theme";
import { clock, SEED_PASSWORDS, SEED_TOTP_SECRET } from "@/mocks/server";
import { totpAt } from "@/mocks/totp";
import { renderApp, resetApp, savedToken } from "./helpers/render-app";

async function signIn(email: string, password: string) {
  await fireEvent.changeText(screen.getByLabelText("Email"), email);
  await fireEvent.changeText(screen.getByLabelText("Password"), password);
  await fireEvent.press(screen.getByText("Sign in"));
}

async function enterCode(code: string) {
  await fireEvent.changeText(screen.getByLabelText("Authentication code"), code);
  await fireEvent.press(screen.getByText("Verify"));
}

beforeEach(resetApp);

describe("two-factor sign-in (UP-10)", () => {
  beforeEach(async () => {
    await renderApp("/login");
    await screen.findByText("Welcome back");
    await signIn("bilal@example.com", SEED_PASSWORDS.homeowner);
    await screen.findByText("Two-factor authentication");
  });

  it("asks for the code after a correct password and signs in with it", async () => {
    expect(screen).toHavePathname("/two-factor");
    expect(savedToken()).toBeUndefined();
    await enterCode(totpAt(SEED_TOTP_SECRET, Date.now()));
    expect(await screen.findByText("No cameras yet")).toBeTruthy();
    expect(screen).toHavePathname("/cameras");
  });

  it("checks the code format before calling the server", async () => {
    await enterCode("12");
    expect(await screen.findByText("Enter the 6-digit code from your authenticator app.")).toBeTruthy();
  });

  it("explains a wrong code", async () => {
    await enterCode("000000");
    expect(
      await screen.findByText("That code is not correct. Check your authenticator app and try again."),
    ).toBeTruthy();
  });

  it("starts again when the 5-minute sign-in step has expired", async () => {
    const start = Date.now();
    clock.now = () => start + 5 * 60_000;
    await enterCode(totpAt(SEED_TOTP_SECRET, start + 5 * 60_000));
    expect(await screen.findByText("Your sign-in attempt has expired. Please sign in again.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Back to sign in"));
    expect(await screen.findByText("Welcome back")).toBeTruthy();
  });

  it("locks the account after 5 wrong codes", async () => {
    for (let i = 0; i < 5; i++) await enterCode("000000");
    expect(await screen.findByText("Account temporarily locked")).toBeTruthy();
    expect(screen).toHavePathname("/locked");
  });
});

describe("account lock (UP-08)", () => {
  it("opens the locked screen on the 5th wrong password", async () => {
    await renderApp("/login");
    await screen.findByText("Welcome back");
    for (let i = 0; i < 4; i++) {
      await signIn("ayesha@example.com", "Wrong1234");
      await screen.findByText("Email or password is incorrect.");
    }
    await signIn("ayesha@example.com", "Wrong1234");
    expect(await screen.findByText("Account temporarily locked")).toBeTruthy();
    expect(screen.getByText(/Try again in 15 minutes \(at /)).toBeTruthy();
  });

  it("says when the lock has ended", async () => {
    const until = "2026-12-25T10:15:00.000Z";
    await renderLocked(until, Date.parse(until) + 1000);
    expect(screen.getByText("The lock has ended. You can try signing in again.")).toBeTruthy();
  });

  it("counts down the minutes left", async () => {
    const until = "2026-12-25T10:15:00.000Z";
    await renderLocked(until, Date.parse(until) - 60_000);
    expect(screen.getByText(/Try again in 1 minute \(at /)).toBeTruthy();
  });
});

function renderLocked(until: string, now: number) {
  const Locked = () => (
    <ThemeProvider>
      <AccountLocked until={until} now={() => now} />
    </ThemeProvider>
  );
  return renderRouter({ index: Locked }, { initialUrl: "/" });
}
