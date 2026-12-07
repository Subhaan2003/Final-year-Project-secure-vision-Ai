import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/lib/config";
import { getDb } from "@/mocks/db";
import { issueAccessToken } from "@/mocks/http";
import { nav } from "@/test/navigation";
import { renderSignedIn } from "@/test/render";
import { NewProperty, PropertiesList, PropertyDetail } from "./properties-screens";

async function call(method: string, path: string, userId: string, body?: unknown) {
  const { access_token } = issueAccessToken(getDb().users.find((u) => u.id === userId)!);
  const res = await fetch(apiUrl(path), {
    method,
    headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

describe("properties API (UP-04, mock)", () => {
  it("returns only the signed-in Homeowner's properties", async () => {
    const ayesha = await call("GET", "/properties", "usr_ayesha");
    expect(ayesha.body.items.map((p: { name: string }) => p.name)).toEqual(["Home", "Parents' house"]);
    expect(ayesha.body.items[0]).not.toHaveProperty("owner_id");
    const bilal = await call("GET", "/properties", "usr_bilal");
    expect(bilal.body.items).toHaveLength(1);
  });

  it("hides other Homeowners' properties as not found", async () => {
    expect((await call("GET", "/properties/prp_bilal_home", "usr_ayesha")).status).toBe(404);
    expect(
      (await call("PATCH", "/properties/prp_bilal_home", "usr_ayesha", { name: "Mine now" })).status,
    ).toBe(404);
    expect(getDb().properties.find((p) => p.id === "prp_bilal_home")!.name).toBe("Home");
  });

  it("is for Homeowners only", async () => {
    expect((await call("GET", "/properties", "usr_admin")).status).toBe(403);
  });

  it("validates fields and rejects unknown ones", async () => {
    const bad = await call("POST", "/properties", "usr_ayesha", { name: "", address: "x", city: "" });
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.body.error.details.fields).sort()).toEqual(["address", "city", "name"]);
    const extra = await call("POST", "/properties", "usr_ayesha", {
      name: "Shop",
      address: "Main Boulevard 1",
      city: "Lahore",
      owner_id: "usr_bilal",
    });
    expect(extra.status).toBe(422);
  });

  it("creates and updates a property", async () => {
    const created = await call("POST", "/properties", "usr_ayesha", {
      name: "Farmhouse",
      address: "Bedian Road, Plot 9",
      city: "Lahore",
    });
    expect(created.status).toBe(201);
    const updated = await call("PATCH", `/properties/${created.body.id}`, "usr_ayesha", { city: "Kasur" });
    expect(updated.body).toMatchObject({ name: "Farmhouse", city: "Kasur" });
  });
});

describe("Properties screens (UP-04)", () => {
  it("lists properties as links", async () => {
    await renderSignedIn("usr_ayesha", <PropertiesList />);
    expect(await screen.findByRole("link", { name: /Parents' house/ })).toHaveAttribute(
      "href",
      "/homeowner/properties/prp_ayesha_parents",
    );
  });

  it("shows an empty state", async () => {
    getDb().properties = [];
    await renderSignedIn("usr_ayesha", <PropertiesList />);
    expect(await screen.findByText("No properties yet")).toBeInTheDocument();
  });

  it("adds a property", async () => {
    const { user } = await renderSignedIn("usr_ayesha", <NewProperty />);
    await user.click(screen.getByRole("button", { name: "Add property" }));
    expect(await screen.findByText("Enter the street address.")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Property name"), "Farmhouse");
    await user.type(screen.getByLabelText("Address"), "Bedian Road, Plot 9");
    await user.type(screen.getByLabelText("City"), "Lahore");
    await user.click(screen.getByRole("button", { name: "Add property" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalled());
    const created = getDb().properties.find((p) => p.name === "Farmhouse")!;
    expect(created.owner_id).toBe("usr_ayesha");
    expect(nav.push).toHaveBeenCalledWith(`/homeowner/properties/${created.id}?created=1`);
  });

  it("edits a property", async () => {
    nav.params = { id: "prp_ayesha_home" };
    const { user } = await renderSignedIn("usr_ayesha", <PropertyDetail />);
    await user.click(await screen.findByRole("button", { name: "Edit property" }));
    const city = screen.getByLabelText("City");
    await user.clear(city);
    await user.type(city, "Karachi");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Changes saved.")).toBeInTheDocument();
    expect(screen.getByText("House 12, Street 4, DHA Phase 5, Karachi")).toBeInTheDocument();
  });

  it("shows 'not found' for someone else's property", async () => {
    nav.params = { id: "prp_bilal_home" };
    await renderSignedIn("usr_ayesha", <PropertyDetail />);
    expect(await screen.findByText("Property not found")).toBeInTheDocument();
  });
});
