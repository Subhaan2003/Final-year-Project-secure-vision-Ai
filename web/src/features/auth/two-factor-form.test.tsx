import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { clock, MINUTE } from "@/mocks/clock";
import { SEED_PASSWORDS, SEED_TOTP_SECRET } from "@/mocks/db";
import { totpAt } from "@/mocks/totp";
import { nav } from "@/test/navigation";
import { renderWithProviders } from "@/test/render";
import { LoginForm } from "./login-form";
import { TwoFactorForm } from "./two-factor-form";

/** Signs in Bilal (2FA enabled) with his password, then shows the 2FA step. */
async function reachTwoFactorStep() {
  const utils = renderWithProviders(<LoginForm />);
  await utils.user.type(screen.getByLabelText("Email"), "bilal@example.com");
  await utils.user.type(screen.getByLabelText("Password"), SEED_PASSWORDS.homeowner);
  await utils.user.click(screen.getByRole("button", { name: "Sign in" }));
  await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/login/2fa"));
  utils.rerender(<TwoFactorForm />);
  return utils;
}

describe("TwoFactorForm (UP-10)", () => {
  it("asks to sign in first when there is no pending 2FA login", () => {
    renderWithProviders(<TwoFactorForm />);
    expect(screen.getByText("Start by signing in with your email and password.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/login");
  });

  it("does not sign in with the password alone when 2FA is on", async () => {
    await reachTwoFactorStep();
    expect(screen.getByLabelText("Authentication code")).toBeInTheDocument();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it("validates the code format", async () => {
    const { user } = await reachTwoFactorStep();
    await user.type(screen.getByLabelText("Authentication code"), "12ab");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(
      await screen.findByText("Enter the 6-digit code from your authenticator app."),
    ).toBeInTheDocument();
  });

  it("rejects a wrong code and lets the user try again", async () => {
    const { user } = await reachTwoFactorStep();
    const wrong = (await totpAt(SEED_TOTP_SECRET, clock.now() - 10 * MINUTE)) as string;
    await user.type(screen.getByLabelText("Authentication code"), wrong);
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That code is not correct.");
    expect(screen.getByLabelText("Authentication code")).toHaveValue("");
  });

  it("signs in with the correct code from the authenticator app", async () => {
    const { user } = await reachTwoFactorStep();
    const code = await totpAt(SEED_TOTP_SECRET, clock.now());
    await user.type(screen.getByLabelText("Authentication code"), code);
    await user.click(screen.getByRole("button", { name: "Verify" }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/homeowner/properties"));
  });

  it("locks the account after 5 wrong codes (same rule as passwords)", async () => {
    const { user } = await reachTwoFactorStep();
    for (let i = 0; i < 4; i++) {
      await user.type(screen.getByLabelText("Authentication code"), "000000");
      await user.click(screen.getByRole("button", { name: "Verify" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("That code is not correct.");
    }
    await user.type(screen.getByLabelText("Authentication code"), "000000");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    await waitFor(() =>
      expect(nav.push).toHaveBeenCalledWith(expect.stringMatching(/^\/account-locked\?until=/)),
    );
  });

  it("expires the 2FA step after 5 minutes", async () => {
    const { user } = await reachTwoFactorStep();
    clock.advance(5 * MINUTE);
    const code = await totpAt(SEED_TOTP_SECRET, clock.now());
    await user.type(screen.getByLabelText("Authentication code"), code);
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(
      await screen.findByText("Your sign-in attempt has expired. Please sign in again."),
    ).toBeInTheDocument();
  });
});
