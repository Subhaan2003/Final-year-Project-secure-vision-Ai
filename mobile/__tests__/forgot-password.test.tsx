import { fireEvent, screen } from "expo-router/testing-library";
import { requestPasswordReset } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/errors";
import { sentPasswordLinks } from "@/mocks/server";
import { renderApp, resetApp } from "./helpers/render-app";

const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);

async function signIn(email: string, password: string) {
  await type("Email", email);
  await type("Password", password);
  await fireEvent.press(screen.getByText("Sign in"));
}

beforeEach(() => {
  resetApp();
});

describe("forgot password API (UP-07)", () => {
  it("sends a link to an existing account", async () => {
    await requestPasswordReset("  Ayesha@Example.com ");
    expect(sentPasswordLinks()).toEqual([{ email: "ayesha@example.com", kind: "reset", at: expect.any(Number) }]);
  });

  it("answers the same for an unknown or deactivated account, without sending", async () => {
    await expect(requestPasswordReset("nobody@example.com")).resolves.toBeUndefined();
    await expect(requestPasswordReset("sara@example.com")).resolves.toBeUndefined();
    expect(sentPasswordLinks()).toEqual([]);
  });

  it("refuses an invalid email", async () => {
    const error = await requestPasswordReset("not-an-email").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).details).toMatchObject({ fields: { email: "Enter a valid email address." } });
  });
});

describe("forgot password screen (UP-07)", () => {
  it("opens from sign-in with the typed email and sends the link", async () => {
    await renderApp("/login");
    await screen.findByText("Welcome back");
    await type("Email", "ayesha@example.com");
    await fireEvent.press(screen.getByText("Forgot password?"));
    expect(await screen.findByText("Forgot your password?")).toBeTruthy();
    expect(screen).toHavePathname("/forgot-password");
    expect(screen.getByLabelText("Email").props.value).toBe("ayesha@example.com");

    await fireEvent.press(screen.getByText("Send reset link"));
    expect(await screen.findByText("Check your email")).toBeTruthy();
    expect(
      screen.getByText(
        "If an account exists for ayesha@example.com, we have sent a link to reset the password. The link works once and expires in 15 minutes.",
      ),
    ).toBeTruthy();
    expect(sentPasswordLinks().map((l) => l.email)).toEqual(["ayesha@example.com"]);

    await fireEvent.press(screen.getByText("Back to sign in"));
    expect(await screen.findByText("Welcome back")).toBeTruthy();
  });

  it("shows the same message for an unknown email", async () => {
    await renderApp("/forgot-password");
    await type("Email", "nobody@example.com");
    await fireEvent.press(await screen.findByText("Send reset link"));
    expect(await screen.findByText(/If an account exists for nobody@example.com/)).toBeTruthy();
    expect(sentPasswordLinks()).toEqual([]);
  });

  it("checks the email first", async () => {
    await renderApp("/forgot-password");
    await fireEvent.press(await screen.findByText("Send reset link"));
    expect(await screen.findByText("Enter your email.")).toBeTruthy();
    await type("Email", "ayesha@");
    await fireEvent.press(screen.getByText("Send reset link"));
    expect(await screen.findByText("Enter a valid email address.")).toBeTruthy();
    expect(sentPasswordLinks()).toEqual([]);
  });

  it("opens from the locked screen with the email filled in (UP-08)", async () => {
    await renderApp("/login");
    await screen.findByText("Welcome back");
    for (let i = 0; i < 4; i++) {
      await signIn("ayesha@example.com", "Wrong1234");
      await screen.findByText("Email or password is incorrect.");
    }
    await signIn("ayesha@example.com", "Wrong1234");
    expect(await screen.findByText("Account temporarily locked")).toBeTruthy();
    await fireEvent.press(screen.getByText("Reset password"));
    expect(await screen.findByText("Forgot your password?")).toBeTruthy();
    expect(screen.getByLabelText("Email").props.value).toBe("ayesha@example.com");
  });
});
