import { fireEvent, screen, waitFor, within } from "expo-router/testing-library";
import { Alert, type AlertButton } from "react-native";
import type { LoginResponse } from "@/lib/api/types";
import { mockFetch, SEED_PASSWORDS, sentPasswordLinks } from "@/mocks/server";
import { renderApp, resetApp } from "./helpers/render-app";

async function signedInAs(email: string, password: string) {
  const res = await mockFetch("https://mock.test/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  const body = (await res.json()) as LoginResponse;
  if (body.status !== "ok") throw new Error("expected ok");
  const secure = jest.requireMock("expo-secure-store") as { __store: Map<string, string> };
  secure.__store.set("sv.access_token", body.access_token);
}

const signedInAdmin = () => signedInAs("admin@securevision.test", SEED_PASSWORDS.admin);

function answerConfirm(buttonText: string) {
  return jest.spyOn(Alert, "alert").mockImplementationOnce((_t, _m, buttons?: AlertButton[]) => {
    buttons?.find((b) => b.text === buttonText)?.onPress?.();
  });
}

const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);

beforeEach(() => {
  resetApp();
});

describe("Homeowners (UP-02)", () => {
  it("lists Homeowners with their status and filters them", async () => {
    await signedInAdmin();
    await renderApp("/");
    expect(await screen.findByText("Ayesha Khan")).toBeTruthy();
    expect(within(screen.getByTestId("homeowner-usr_bilal")).getByText("2FA")).toBeTruthy();
    expect(within(screen.getByTestId("homeowner-usr_sara")).getByText("Deactivated")).toBeTruthy();

    await fireEvent.press(screen.getByRole("radio", { name: "Deactivated" }));
    await waitFor(() => expect(screen.queryByText("Ayesha Khan")).toBeNull());
    expect(screen.getByText("Sara Malik")).toBeTruthy();

    await fireEvent.press(screen.getByRole("radio", { name: "All" }));
    await type("Search", "zzz");
    expect(await screen.findByText("No Homeowners match your filters.")).toBeTruthy();
  });

  it("creates a Homeowner and shows the new account", async () => {
    await signedInAdmin();
    await renderApp("/homeowners");
    await fireEvent.press(await screen.findByLabelText("Add Homeowner"));
    await screen.findByText(/We will email a link so the Homeowner can set their own password/);
    await fireEvent.press(screen.getByText("Create Homeowner"));
    expect(await screen.findByText("Enter the full name (at least 2 characters).")).toBeTruthy();

    await type("Full name", "Zara Ali");
    await type("Email", "ayesha@example.com");
    await type("Phone", "+92 300 7654321");
    await fireEvent.press(screen.getByText("Create Homeowner"));
    expect(await screen.findByText("An account with this email already exists.")).toBeTruthy();

    await type("Email", "zara@example.com");
    await fireEvent.press(screen.getByText("Create Homeowner"));
    expect(await screen.findByText("Homeowner created. A set-password email has been sent.")).toBeTruthy();
    expect(screen.getByText("Invited")).toBeTruthy();
    expect(await screen.findByText("Created Homeowner")).toBeTruthy();
    expect(sentPasswordLinks().map((l) => l.email)).toEqual(["zara@example.com"]);

    await fireEvent.press(screen.getByText("Resend set-password link"));
    expect(await screen.findByText("A new set-password link has been emailed.")).toBeTruthy();
  });

  it("edits a Homeowner and records it in the audit trail", async () => {
    await signedInAdmin();
    await renderApp("/homeowners/usr_ayesha");
    await fireEvent.press(await screen.findByText("Edit details"));
    await type("Phone", "+92 301 0000000");
    await fireEvent.press(screen.getByText("Save changes"));
    expect(await screen.findByText("Changes saved.")).toBeTruthy();
    expect(await screen.findByText("Updated Homeowner")).toBeTruthy();
    expect(screen.getByText("Phone: +92 300 1234567 → +92 301 0000000")).toBeTruthy();
  });

  it("deactivates and reactivates an account after asking (UP-09)", async () => {
    await signedInAdmin();
    await renderApp("/homeowners/usr_ayesha");
    const confirm = answerConfirm("Deactivate");
    await fireEvent.press(await screen.findByText("Deactivate account"));
    expect(confirm).toHaveBeenCalledWith(
      "Deactivate Ayesha Khan?",
      "They will be signed out on all devices and will not be able to sign in until an Administrator reactivates the account.",
      expect.any(Array),
    );
    expect(await screen.findByText("Account deactivated. The Homeowner has been signed out.")).toBeTruthy();
    answerConfirm("Reactivate");
    await fireEvent.press(await screen.findByText("Reactivate account"));
    expect(await screen.findByText("Account reactivated. The Homeowner can sign in again.")).toBeTruthy();
  });

  it("resets two-factor authentication (UP-10)", async () => {
    await signedInAdmin();
    await renderApp("/homeowners/usr_bilal");
    answerConfirm("Reset 2FA");
    await fireEvent.press(await screen.findByText("Reset two-factor authentication"));
    expect(
      await screen.findByText(
        "Two-factor authentication has been reset. The Homeowner can sign in with their password and set it up again.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reset two-factor authentication" })).toBeNull();
    expect(await screen.findByText("Reset two-factor authentication")).toBeTruthy(); // the audit trail entry
  });
});

describe("platform settings and audit log (UP-06)", () => {
  it("saves settings within the allowed range and shows the change in the audit log", async () => {
    await signedInAdmin();
    await renderApp("/settings");
    expect((await screen.findByLabelText("Retention period (days)")).props.value).toBe("30");
    await type("Session idle timeout (minutes)", "5");
    await fireEvent.press(screen.getByText("Save settings"));
    expect(await screen.findByText("Enter a whole number from 15 to 120 minutes.")).toBeTruthy();
    await type("Session idle timeout (minutes)", "45");
    await fireEvent.press(screen.getByText("Save settings"));
    expect(await screen.findByText("Settings saved. The change is recorded in the audit log.")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(/^Audit log, tab/));
    expect(await screen.findByText("Changed platform settings")).toBeTruthy();
    expect(screen.getByText("Session idle timeout (minutes): 30 → 45")).toBeTruthy();
  });

  it("puts the defaults back in the form", async () => {
    await signedInAdmin();
    await renderApp("/settings");
    await screen.findByLabelText("Alert cooldown (minutes)");
    await type("Alert cooldown (minutes)", "9");
    await fireEvent.press(screen.getByText("Use defaults"));
    expect(screen.getByLabelText("Alert cooldown (minutes)").props.value).toBe("5");
  });
});

describe("role-based access (UP-03)", () => {
  it("sends a Homeowner away from Administrator screens", async () => {
    await signedInAs("ayesha@example.com", SEED_PASSWORDS.homeowner);
    await renderApp("/homeowners");
    expect(await screen.findByText("Front gate")).toBeTruthy();
    expect(screen).toHavePathname("/cameras");
    expect(screen.queryByLabelText(/^Homeowners, tab/)).toBeNull();
  });

  it("sends an Administrator away from Homeowner screens", async () => {
    await signedInAdmin();
    await renderApp("/cameras");
    expect(await screen.findByText("Ayesha Khan")).toBeTruthy();
    expect(screen).toHavePathname("/homeowners");
  });
});
