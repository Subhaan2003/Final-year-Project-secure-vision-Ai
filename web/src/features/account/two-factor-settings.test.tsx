import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { clock } from "@/mocks/clock";
import { getDb, SEED_PASSWORDS, SEED_TOTP_SECRET } from "@/mocks/db";
import { totpAt } from "@/mocks/totp";
import { renderSignedIn } from "@/test/render";
import { TwoFactorSettings } from "./two-factor-settings";

const user = (id: string) => getDb().users.find((u) => u.id === id)!;

describe("Two-factor settings (UP-10)", () => {
  it("sets up 2FA with a QR code and a confirming code", async () => {
    const { user: u } = await renderSignedIn("usr_ayesha", <TwoFactorSettings />);
    expect(screen.getByText("Off")).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Set up two-factor authentication" }));

    expect(await screen.findByAltText("QR code for your authenticator app")).toHaveAttribute(
      "src",
      expect.stringMatching(/^data:image\/svg\+xml;utf8,/),
    );
    const secret = user("usr_ayesha").totp_pending_secret!;
    expect(screen.getByText(secret)).toBeInTheDocument();
    expect(user("usr_ayesha").totp_enabled).toBe(false);

    await u.type(screen.getByLabelText("Code from the app"), "000000");
    await u.click(screen.getByRole("button", { name: "Turn on" }));
    expect(await screen.findByText(/The code is not correct/)).toBeInTheDocument();
    expect(user("usr_ayesha").totp_enabled).toBe(false);

    await u.clear(screen.getByLabelText("Code from the app"));
    await u.type(screen.getByLabelText("Code from the app"), await totpAt(secret, clock.now()));
    await u.click(screen.getByRole("button", { name: "Turn on" }));
    expect(await screen.findByText("Two-factor authentication is now on.")).toBeInTheDocument();
    expect(screen.getByText("On")).toBeInTheDocument();
    expect(user("usr_ayesha")).toMatchObject({ totp_enabled: true, totp_secret: secret });
  });

  it("after turning it on, sign-in asks for a code", async () => {
    const ayesha = user("usr_ayesha");
    ayesha.totp_enabled = true;
    ayesha.totp_secret = SEED_TOTP_SECRET;
    const res = await fetch(apiUrl("/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "ayesha@example.com", password: SEED_PASSWORDS.homeowner }),
    });
    expect((await res.json()).status).toBe("totp_required");
  });

  it("Administrators can turn it on too", async () => {
    const { user: u } = await renderSignedIn("usr_admin", <TwoFactorSettings />);
    await u.click(screen.getByRole("button", { name: "Set up two-factor authentication" }));
    const secret = await waitFor(() => {
      const s = user("usr_admin").totp_pending_secret;
      if (!s) throw new Error("no secret yet");
      return s;
    });
    await u.type(await screen.findByLabelText("Code from the app"), await totpAt(secret, clock.now()));
    await u.click(screen.getByRole("button", { name: "Turn on" }));
    expect(await screen.findByText("Two-factor authentication is now on.")).toBeInTheDocument();
  });

  it("turning it off needs the password and a valid code", async () => {
    const { user: u } = await renderSignedIn("usr_bilal", <TwoFactorSettings />);
    expect(screen.getByText("On")).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Turn off two-factor authentication" }));

    await u.type(screen.getByLabelText("Password"), "wrong-pass1");
    await u.type(screen.getByLabelText("Code from the app"), "000000");
    await u.click(screen.getByRole("button", { name: "Turn off" }));
    expect(await screen.findByText("Your password is not correct.")).toBeInTheDocument();
    expect(screen.getByText("The code is not correct.")).toBeInTheDocument();
    expect(user("usr_bilal").totp_enabled).toBe(true);

    await u.clear(screen.getByLabelText("Password"));
    await u.type(screen.getByLabelText("Password"), SEED_PASSWORDS.homeowner);
    await u.clear(screen.getByLabelText("Code from the app"));
    await u.type(screen.getByLabelText("Code from the app"), await totpAt(SEED_TOTP_SECRET, clock.now()));
    await u.click(screen.getByRole("button", { name: "Turn off" }));
    expect(await screen.findByText("Two-factor authentication is now off.")).toBeInTheDocument();
    expect(user("usr_bilal")).toMatchObject({ totp_enabled: false, totp_secret: null });
  });
});
