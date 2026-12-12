import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { clock, MINUTE } from "@/mocks/clock";
import { getDb } from "@/mocks/db";
import { sendPasswordLink } from "@/mocks/mailer";
import { setUrl } from "@/test/navigation";
import { renderWithProviders } from "@/test/render";
import { ForgotPasswordForm } from "./forgot-password-form";
import { ResetPasswordForm } from "./reset-password-form";

function openLinkFromLatestEmail() {
  setUrl(new URL(getDb().emails[0].link).pathname + new URL(getDb().emails[0].link).search);
}

describe("ForgotPasswordForm (UP-07)", () => {
  it("validates the email", async () => {
    const { user } = renderWithProviders(<ForgotPasswordForm />);
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByText("Enter your email.")).toBeInTheDocument();
  });

  it("shows the same confirmation for unknown emails", async () => {
    const { user } = renderWithProviders(<ForgotPasswordForm />);
    await user.type(screen.getByLabelText("Email"), "nobody@example.com");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByText("Check your email")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("expires in 15 minutes");
    expect(getDb().emails).toHaveLength(0);
  });

  it("sends a reset email for a real account", async () => {
    const { user } = renderWithProviders(<ForgotPasswordForm />);
    await user.type(screen.getByLabelText("Email"), "ayesha@example.com");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByText("Check your email")).toBeInTheDocument();
    expect(getDb().emails[0].to).toBe("ayesha@example.com");
    // No developer links on normal pages (the mock tools are reached by URL only).
    expect(screen.queryByRole("link", { name: /mailbox/i })).not.toBeInTheDocument();
  });
});

describe("ResetPasswordForm (UP-07 reset, UP-02 set password)", () => {
  it("explains a missing token", () => {
    setUrl("/reset-password");
    renderWithProviders(<ResetPasswordForm />);
    expect(screen.getByRole("alert")).toHaveTextContent("This link is not valid.");
    expect(screen.getByRole("link", { name: "Request a new link" })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
  });

  it("explains an expired link", async () => {
    sendPasswordLink(getDb().users.find((u) => u.id === "usr_ayesha")!, "reset");
    openLinkFromLatestEmail();
    clock.advance(16 * MINUTE);
    renderWithProviders(<ResetPasswordForm />);
    expect(await screen.findByRole("alert")).toHaveTextContent("expired or has already been used");
  });

  it("validates the new password and confirmation", async () => {
    sendPasswordLink(getDb().users.find((u) => u.id === "usr_ayesha")!, "reset");
    openLinkFromLatestEmail();
    const { user } = renderWithProviders(<ResetPasswordForm />);
    await user.type(await screen.findByLabelText("New password"), "abcdefgh");
    await user.type(screen.getByLabelText("Confirm new password"), "abcdefgX");
    await user.click(screen.getByRole("button", { name: "Reset password" }));
    expect(await screen.findByText("Include at least one number.")).toBeInTheDocument();
    expect(screen.getByText("The passwords do not match.")).toBeInTheDocument();
  });

  it("resets the password, after which the link is used up", async () => {
    sendPasswordLink(getDb().users.find((u) => u.id === "usr_ayesha")!, "reset");
    openLinkFromLatestEmail();
    const { user, unmount } = renderWithProviders(<ResetPasswordForm />);
    expect(await screen.findByText("Reset your password")).toBeInTheDocument();
    expect(screen.getByText("ayesha@example.com")).toBeInTheDocument();
    await user.type(screen.getByLabelText("New password"), "BrandNew123");
    await user.type(screen.getByLabelText("Confirm new password"), "BrandNew123");
    await user.click(screen.getByRole("button", { name: "Reset password" }));
    expect(await screen.findByText("Your password has been reset")).toBeInTheDocument();
    expect(getDb().users.find((u) => u.id === "usr_ayesha")!.password).toBe("BrandNew123");
    unmount();

    renderWithProviders(<ResetPasswordForm />);
    expect(await screen.findByRole("alert")).toHaveTextContent("expired or has already been used");
  });

  it("shows 'Set your password' for a new Homeowner's link", async () => {
    const ayesha = getDb().users.find((u) => u.id === "usr_ayesha")!;
    ayesha.status = "invited";
    ayesha.password = null;
    sendPasswordLink(ayesha, "set");
    openLinkFromLatestEmail();
    const { user } = renderWithProviders(<ResetPasswordForm />);
    expect(await screen.findByRole("heading", { name: "Set your password" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("New password"), "Welcome123");
    await user.type(screen.getByLabelText("Confirm new password"), "Welcome123");
    await user.click(screen.getByRole("button", { name: "Set password" }));
    expect(await screen.findByText("Your password is set")).toBeInTheDocument();
    expect(ayesha.status).toBe("active");
  });
});
