import { fireEvent, screen } from "expo-router/testing-library";
import type { LoginResponse } from "@/lib/api/types";
import { mockFetch, SEED_PASSWORDS } from "@/mocks/server";
import { renderApp, resetApp } from "./helpers/render-app";

async function signedIn() {
  const res = await mockFetch("https://mock.test/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "ayesha@example.com", password: SEED_PASSWORDS.homeowner }),
  });
  const body = (await res.json()) as LoginResponse;
  if (body.status !== "ok") throw new Error("expected ok");
  const secure = jest.requireMock("expo-secure-store") as { __store: Map<string, string> };
  secure.__store.set("sv.access_token", body.access_token);
}

async function openAccount() {
  await renderApp("/");
  await screen.findByText("Front gate");
  await fireEvent.press(screen.getByLabelText(/^Account, tab/));
  await screen.findByText("Ayesha Khan");
}

const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);

beforeEach(async () => {
  resetApp();
  await signedIn();
});

describe("edit profile (UP-05)", () => {
  async function openProfile() {
    await openAccount();
    await fireEvent.press(screen.getByText("Edit profile"));
    await screen.findByText("Save profile");
  }

  it("opens with the current details and a locked email", async () => {
    await openProfile();
    expect(screen).toHavePathname("/account/profile");
    expect(screen.getByLabelText("Full name").props.value).toBe("Ayesha Khan");
    expect(screen.getByLabelText("Phone").props.value).toBe("+92 300 1234567");
    expect(screen.getByLabelText("Email").props.editable).toBe(false);
    expect(screen.getByText("Only an Administrator can change your email address.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save profile" }).props.accessibilityState.disabled).toBe(true);
  });

  it("saves a new name and phone and shows them on the Account screen", async () => {
    await openProfile();
    await type("Full name", "Ayesha K. Khan");
    await type("Phone", "+92 301 7654321");
    await fireEvent.press(screen.getByText("Save profile"));
    expect(await screen.findByText("Your profile has been updated.")).toBeTruthy();

    await renderApp("/account");
    expect(await screen.findByText("Ayesha K. Khan")).toBeTruthy();
    expect(screen.getByText("+92 301 7654321")).toBeTruthy();
  });

  it("checks the fields before saving", async () => {
    await openProfile();
    await type("Full name", "A");
    await type("Phone", "phone");
    await fireEvent.press(screen.getByText("Save profile"));
    expect(await screen.findByText("Enter the full name (at least 2 characters).")).toBeTruthy();
    expect(screen.getByText("Enter a valid phone number, e.g. +92 300 1234567.")).toBeTruthy();
  });
});

describe("change password (UP-05)", () => {
  async function openPassword() {
    await openAccount();
    await fireEvent.press(screen.getByText("Change password"));
    await screen.findByLabelText("Current password");
  }

  it("shows the password rules", async () => {
    await openPassword();
    expect(screen).toHavePathname("/account/password");
    expect(screen.getByText("At least 8 characters")).toBeTruthy();
    expect(screen.getByText("At least one letter")).toBeTruthy();
    expect(screen.getByText("At least one number")).toBeTruthy();
  });

  it("changes the password and clears the form", async () => {
    await openPassword();
    await type("Current password", SEED_PASSWORDS.homeowner);
    await type("New password", "NewPass123");
    await type("Confirm new password", "NewPass123");
    await fireEvent.press(screen.getByRole("button", { name: "Change password" }));
    expect(
      await screen.findByText("Your password has been changed. Other devices have been signed out."),
    ).toBeTruthy();
    expect(screen.getByLabelText("Current password").props.value).toBe("");

    const newLogin = await mockFetch("https://mock.test/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "ayesha@example.com", password: "NewPass123" }),
    });
    expect(newLogin.status).toBe(200);
  });

  it("shows the server's message for a wrong current password", async () => {
    await openPassword();
    await type("Current password", "Wrong1234");
    await type("New password", "NewPass123");
    await type("Confirm new password", "NewPass123");
    await fireEvent.press(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText("Your current password is not correct.")).toBeTruthy();
  });

  it("checks the rules and the confirmation before sending", async () => {
    await openPassword();
    await type("Current password", SEED_PASSWORDS.homeowner);
    await type("New password", "abcdefgh");
    await type("Confirm new password", "abcdefgx");
    await fireEvent.press(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText("Include at least one number.")).toBeTruthy();
    expect(screen.getByText("The passwords do not match.")).toBeTruthy();
  });
});
