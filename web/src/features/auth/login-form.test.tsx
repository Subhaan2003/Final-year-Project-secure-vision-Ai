import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SEED_PASSWORDS } from "@/mocks/db";
import { nav, setUrl } from "@/test/navigation";
import { renderWithProviders } from "@/test/render";
import { LoginForm } from "./login-form";

async function fillAndSubmit(
  user: ReturnType<typeof renderWithProviders>["user"],
  email: string,
  password: string,
) {
  if (email) await user.type(screen.getByLabelText("Email"), email);
  if (password) await user.type(screen.getByLabelText("Password"), password);
  await user.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("LoginForm (UP-01)", () => {
  it("shows validation messages for empty fields", async () => {
    const { user } = renderWithProviders(<LoginForm />);
    await fillAndSubmit(user, "", "");
    expect(await screen.findByText("Enter your email.")).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
  });

  it("rejects an invalid email format before calling the API", async () => {
    const { user } = renderWithProviders(<LoginForm />);
    await fillAndSubmit(user, "not-an-email", "x");
    expect(await screen.findByText("Enter a valid email address.")).toBeInTheDocument();
  });

  it("shows a generic error for wrong credentials", async () => {
    const { user } = renderWithProviders(<LoginForm />);
    await fillAndSubmit(user, "ayesha@example.com", "wrong-password1");
    expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is incorrect.");
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it("explains a deactivated account", async () => {
    const { user } = renderWithProviders(<LoginForm />);
    await fillAndSubmit(user, "sara@example.com", SEED_PASSWORDS.homeowner);
    expect(await screen.findByRole("alert")).toHaveTextContent("deactivated");
  });

  it("signs a Homeowner in and opens the Homeowner area", async () => {
    const { user } = renderWithProviders(<LoginForm />);
    await fillAndSubmit(user, "ayesha@example.com", SEED_PASSWORDS.homeowner);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/homeowner/properties"));
  });

  it("signs an Administrator in and opens the Administrator area", async () => {
    const { user } = renderWithProviders(<LoginForm />);
    await fillAndSubmit(user, "admin@securevision.test", SEED_PASSWORDS.admin);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/admin/homeowners"));
  });

  it("returns to a safe ?next= path after sign-in", async () => {
    setUrl("/login?next=/admin/settings");
    const { user } = renderWithProviders(<LoginForm />);
    await fillAndSubmit(user, "admin@securevision.test", SEED_PASSWORDS.admin);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/admin/settings"));
  });

  it("ignores an off-site ?next= value", async () => {
    setUrl("/login?next=//evil.test/phish");
    const { user } = renderWithProviders(<LoginForm />);
    await fillAndSubmit(user, "admin@securevision.test", SEED_PASSWORDS.admin);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/admin/homeowners"));
  });

  it("has a link to the forgot-password page and no sign-up link", () => {
    renderWithProviders(<LoginForm />);
    expect(screen.getByRole("link", { name: "Forgot password?" })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
    expect(screen.queryByRole("link", { name: /sign up|register/i })).not.toBeInTheDocument();
  });
});
