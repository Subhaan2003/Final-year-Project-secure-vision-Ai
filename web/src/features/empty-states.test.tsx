import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { getDb } from "@/mocks/db";
import { renderSignedIn } from "@/test/render";
import { HomeownersList } from "./homeowners/homeowners-list";
import { PropertiesList } from "./properties/properties-screens";

describe("empty states have one clear action (DESIGN.md 7.2)", () => {
  it("Homeowners", async () => {
    getDb().users = getDb().users.filter((u) => u.role !== "Homeowner");
    await renderSignedIn("usr_admin", <HomeownersList />);
    expect(await screen.findByRole("link", { name: "Add your first Homeowner" })).toHaveAttribute(
      "href",
      "/admin/homeowners/new",
    );
  });

  it("Properties", async () => {
    getDb().properties = [];
    await renderSignedIn("usr_ayesha", <PropertiesList />);
    expect(await screen.findByRole("link", { name: "Add your first property" })).toHaveAttribute(
      "href",
      "/homeowner/properties/new",
    );
  });
});
