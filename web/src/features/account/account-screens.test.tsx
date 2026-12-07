import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { getDb, SEED_PASSWORDS } from "@/mocks/db";
import { issueAccessToken } from "@/mocks/http";
import { renderSignedIn } from "@/test/render";
import { ChangePasswordForm } from "./change-password-form";
import { ProfileForm } from "./profile-form";

const user = (id: string) => getDb().users.find((u) => u.id === id)!;

async function call(method: string, path: string, body: unknown, userId = "usr_ayesha") {
  const { access_token } = issueAccessToken(user(userId));
  const res = await fetch(apiUrl(path), {
    method,
    headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, token: access_token };
}

describe("profile and password API (UP-05, mock)", () => {
  it("updates name and phone but never email", async () => {
    const ok = await call("PATCH", "/me", { full_name: "Ayesha K.", phone: "+92 300 0000001" });
    expect(ok.status).toBe(200);
    expect(ok.body.user).toMatchObject({ full_name: "Ayesha K.", phone: "+92 300 0000001" });
    const email = await call("PATCH", "/me", { email: "new@example.com" });
    expect(email.status).toBe(422);
    expect(user("usr_ayesha").email).toBe("ayesha@example.com");
    expect((await call("PATCH", "/me", { role: "Administrator" })).status).toBe(422);
    expect(user("usr_ayesha").role).toBe("Homeowner");
  });

  it("requires a phone for Homeowners but not for Administrators", async () => {
    expect((await call("PATCH", "/me", { phone: "" })).status).toBe(422);
    expect((await call("PATCH", "/me", { phone: "" }, "usr_admin")).status).toBe(200);
  });

  it("changes the password only with the correct current password", async () => {
    const wrong = await call("POST", "/me/password", { current_password: "nope", new_password: "Better123" });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe("INVALID_CURRENT_PASSWORD");
    const weak = await call("POST", "/me/password", {
      current_password: SEED_PASSWORDS.homeowner,
      new_password: "weak",
    });
    expect(weak.status).toBe(422);
    const same = await call("POST", "/me/password", {
      current_password: SEED_PASSWORDS.homeowner,
      new_password: SEED_PASSWORDS.homeowner,
    });
    expect(same.status).toBe(422);
    expect(user("usr_ayesha").password).toBe(SEED_PASSWORDS.homeowner);
  });

  it("keeps this session but signs out other sessions", async () => {
    const other = issueAccessToken(user("usr_ayesha")).access_token;
    const res = await call("POST", "/me/password", {
      current_password: SEED_PASSWORDS.homeowner,
      new_password: "Better123",
    });
    expect(res.status).toBe(204);
    const me = (token: string) =>
      fetch(apiUrl("/me"), { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.status);
    expect(await me(res.token)).toBe(200);
    expect(await me(other)).toBe(401);
  });
});

describe("Profile screen (UP-05)", () => {
  it("shows email as read-only and saves name and phone", async () => {
    const { user: u } = await renderSignedIn("usr_ayesha", <ProfileForm />);
    expect(screen.getByLabelText("Email")).toHaveValue("ayesha@example.com");
    expect(screen.getByLabelText("Email")).toBeDisabled();
    expect(screen.getByText("Only an Administrator can change your email address.")).toBeInTheDocument();

    const name = screen.getByLabelText("Full name");
    await u.clear(name);
    await u.type(name, "Ayesha Khan Siddiqui");
    await u.click(screen.getByRole("button", { name: "Save profile" }));
    expect(await screen.findByText("Your profile has been updated.")).toBeInTheDocument();
    expect(user("usr_ayesha").full_name).toBe("Ayesha Khan Siddiqui");
  });

  it("validates the phone number", async () => {
    const { user: u } = await renderSignedIn("usr_ayesha", <ProfileForm />);
    const phone = screen.getByLabelText("Phone");
    await u.clear(phone);
    await u.type(phone, "call me");
    await u.click(screen.getByRole("button", { name: "Save profile" }));
    expect(await screen.findByText(/Enter a valid phone number/)).toBeInTheDocument();
  });

  it("phone is optional for Administrators", async () => {
    await renderSignedIn("usr_admin", <ProfileForm />);
    expect(screen.getByLabelText("Phone (optional)")).toBeInTheDocument();
  });
});

describe("Change password screen (UP-05)", () => {
  async function fill(u: Awaited<ReturnType<typeof renderSignedIn>>["user"], current: string, next: string, confirm = next) {
    await u.type(screen.getByLabelText("Current password"), current);
    await u.type(screen.getByLabelText("New password"), next);
    await u.type(screen.getByLabelText("Confirm new password"), confirm);
    await u.click(screen.getByRole("button", { name: "Change password" }));
  }

  it("shows the API error for a wrong current password", async () => {
    const { user: u } = await renderSignedIn("usr_ayesha", <ChangePasswordForm />);
    await fill(u, "wrong-pass1", "Better123");
    expect(await screen.findByText("Your current password is not correct.")).toBeInTheDocument();
  });

  it("checks the policy and confirmation before calling the API", async () => {
    const { user: u } = await renderSignedIn("usr_ayesha", <ChangePasswordForm />);
    await fill(u, SEED_PASSWORDS.homeowner, "short", "different");
    expect(await screen.findByText("Use at least 8 characters.")).toBeInTheDocument();
    expect(screen.getByText("The passwords do not match.")).toBeInTheDocument();
  });

  it("changes the password", async () => {
    const { user: u } = await renderSignedIn("usr_ayesha", <ChangePasswordForm />);
    await fill(u, SEED_PASSWORDS.homeowner, "Better123");
    expect(await screen.findByText(/Your password has been changed/)).toBeInTheDocument();
    expect(user("usr_ayesha").password).toBe("Better123");
    expect(screen.getByLabelText("Current password")).toHaveValue("");
  });
});
