import { fireEvent, screen } from "expo-router/testing-library";
import { propertiesApi } from "@/lib/api/properties";
import type { LoginResponse } from "@/lib/api/types";
import { mockFetch, SEED_PASSWORDS } from "@/mocks/server";
import { renderApp, resetApp } from "./helpers/render-app";

async function signedIn(email = "ayesha@example.com") {
  const res = await mockFetch("https://mock.test/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password: SEED_PASSWORDS.homeowner }),
  });
  const body = (await res.json()) as LoginResponse;
  if (body.status !== "ok") throw new Error("expected ok");
  const secure = jest.requireMock("expo-secure-store") as { __store: Map<string, string> };
  secure.__store.set("sv.access_token", body.access_token);
}

const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);

beforeEach(() => {
  resetApp();
});

describe("properties (UP-04)", () => {
  it("opens from the Account tab and lists the Homeowner's own properties", async () => {
    await signedIn();
    await renderApp("/");
    await screen.findByText("Front gate");
    await fireEvent.press(screen.getByLabelText(/^Account, tab/));
    await fireEvent.press(await screen.findByText("Your properties"));
    expect(await screen.findByText("Parents' house")).toBeTruthy();
    expect(screen).toHavePathname("/account/properties");
    expect(screen.getByText("House 12, Street 4, DHA Phase 5, Lahore")).toBeTruthy();
    expect(screen.getByText("45-B, Block C, Model Town, Lahore")).toBeTruthy();
    // Bilal's property is never shown to Ayesha.
    expect(screen.queryByText(/F-8\/3/)).toBeNull();
  });

  it("adds a property and opens it", async () => {
    await signedIn();
    await renderApp("/account/properties");
    await fireEvent.press(await screen.findByText("Add property"));
    await screen.findByText("Register a home you want to monitor.");
    await type("Property name", "Farm house");
    await type("Address", "Plot 9, Bedian Road");
    await type("City", "Lahore");
    await fireEvent.press(screen.getByRole("button", { name: "Add property" }));
    expect(await screen.findByText("Property added.")).toBeTruthy();
    expect(screen.getByText("Farm house")).toBeTruthy();
    expect(screen.getByText("Plot 9, Bedian Road")).toBeTruthy();
    expect(await screen.findByText("No cameras at this property yet")).toBeTruthy();

    await renderApp("/account/properties");
    expect(await screen.findByText("Farm house")).toBeTruthy();
  });

  it("checks the fields before adding", async () => {
    await signedIn();
    await renderApp("/account/properties/new");
    await fireEvent.press(await screen.findByRole("button", { name: "Add property" }));
    expect(await screen.findByText("Enter a name (at least 2 characters), e.g. “Home”.")).toBeTruthy();
    expect(screen.getByText("Enter the street address.")).toBeTruthy();
    expect(screen.getByText("Enter the city.")).toBeTruthy();
  });

  it("shows a property with its cameras, and edits it", async () => {
    await signedIn();
    await renderApp("/account/properties/prp_ayesha_home");
    expect(await screen.findByText("Cameras at this property")).toBeTruthy();
    expect(await screen.findByText("Front gate")).toBeTruthy();
    expect(screen.getByText("Backyard")).toBeTruthy();
    expect(screen.queryByText(/delete/i)).toBeNull();

    await fireEvent.press(screen.getByText("Edit"));
    expect(screen.getByLabelText("Property name").props.value).toBe("Home");
    await type("Property name", "Main home");
    await type("City", "L");
    await fireEvent.press(screen.getByText("Save changes"));
    expect(await screen.findByText("Enter the city.")).toBeTruthy();
    await type("City", "Lahore");
    await fireEvent.press(screen.getByText("Save changes"));
    expect(await screen.findByText("Changes saved.")).toBeTruthy();
    expect(screen.getByText("Main home")).toBeTruthy();
    expect(screen.queryByText("Save changes")).toBeNull();
  });

  it("cancels an edit without saving", async () => {
    await signedIn();
    await renderApp("/account/properties/prp_ayesha_parents");
    await fireEvent.press(await screen.findByText("Edit"));
    await type("Property name", "Something else");
    await fireEvent.press(screen.getByText("Cancel"));
    expect(screen.getByText("Parents' house")).toBeTruthy();
    expect(screen.queryByText("Something else")).toBeNull();
    expect(await screen.findByText("No cameras at this property yet")).toBeTruthy();
  });

  it("opens a camera from the property", async () => {
    await signedIn();
    await renderApp("/account/properties/prp_ayesha_home");
    await fireEvent.press(await screen.findByText("Front gate"));
    expect(await screen.findByText("AI detection")).toBeTruthy();
    expect(screen).toHavePathname("/cameras/cam_front_gate");
  });

  it("says not found for another Homeowner's property", async () => {
    await signedIn();
    await renderApp("/account/properties/prp_bilal_home");
    expect(await screen.findByText("Property not found")).toBeTruthy();
    expect(screen.queryByText(/F-8\/3/)).toBeNull();
  });

  it("shows the empty state when there are no properties", async () => {
    const list = jest.spyOn(propertiesApi, "list").mockResolvedValue([]);
    await signedIn();
    await renderApp("/account/properties");
    expect(await screen.findByText("No properties yet")).toBeTruthy();
    await fireEvent.press(screen.getByText("Add your first property"));
    expect(await screen.findByText("Register a home you want to monitor.")).toBeTruthy();
    list.mockRestore();
  });
});
