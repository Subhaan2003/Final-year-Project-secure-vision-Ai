import { session } from "@/lib/api";
import { listCameras } from "@/lib/api/cameras";
import { ApiError } from "@/lib/api/errors";
import { propertiesApi } from "@/lib/api/properties";
import type { LoginResponse } from "@/lib/api/types";
import { propertySchema } from "@/lib/validation/property";
import { clock, mockFetch, resetMockDb, SEED_PASSWORDS } from "@/mocks/server";

async function signIn(email: string, password: string): Promise<void> {
  const res = await mockFetch("https://mock.test/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  const body = (await res.json()) as LoginResponse;
  if (body.status !== "ok") throw new Error("expected ok");
  session.setAccessToken(body.access_token);
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
  }
  throw new Error("expected an ApiError");
}

let now = 1_800_000_000_000;

beforeEach(() => {
  now = 1_800_000_000_000;
  clock.now = () => now;
  resetMockDb();
  session.setAccessToken(null);
});

describe("properties (UP-04)", () => {
  it("lists only the signed-in Homeowner's properties", async () => {
    await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
    const items = await propertiesApi.list();
    expect(items.map((p) => p.name)).toEqual(["Home", "Parents' house"]);
    expect(items[0]).toEqual({
      id: "prp_ayesha_home",
      name: "Home",
      address: "House 12, Street 4, DHA Phase 5",
      city: "Lahore",
      created_at: expect.any(String),
      updated_at: expect.any(String),
    });
  });

  it("adds a property, trimming the fields, and lists it last", async () => {
    await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
    now += 1000;
    const created = await propertiesApi.create({ name: "  Farm house ", address: "Plot 9, Bedian Road", city: "Lahore" });
    expect(created).toMatchObject({ name: "Farm house", address: "Plot 9, Bedian Road", city: "Lahore" });
    expect((await propertiesApi.list()).map((p) => p.name)).toEqual(["Home", "Parents' house", "Farm house"]);
    expect(await propertiesApi.get(created.id)).toEqual(created);
  });

  it("refuses invalid fields with the same messages as the web", async () => {
    await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
    const error = await failure(propertiesApi.create({ name: "H", address: "x", city: "" }));
    expect(error.status).toBe(422);
    expect(error.details).toMatchObject({
      fields: {
        name: "Enter a name (at least 2 characters), e.g. “Home”.",
        address: "Enter the street address.",
        city: "Enter the city.",
      },
    });
  });

  it("edits only the given fields and moves updated_at", async () => {
    await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
    const before = await propertiesApi.get("prp_ayesha_home");
    now += 60_000;
    const after = await propertiesApi.update("prp_ayesha_home", { name: "Main home" });
    expect(after).toMatchObject({ name: "Main home", address: before.address, city: before.city });
    expect(after.updated_at).not.toBe(before.updated_at);
    expect(after.created_at).toBe(before.created_at);
  });

  it("treats another Homeowner's property as not found", async () => {
    await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
    expect((await failure(propertiesApi.get("prp_bilal_home"))).status).toBe(404);
    expect((await failure(propertiesApi.update("prp_bilal_home", { name: "Mine now" }))).status).toBe(404);
  });

  it("is for Homeowners only", async () => {
    await signIn("admin@securevision.test", SEED_PASSWORDS.admin);
    expect((await failure(propertiesApi.list())).status).toBe(403);
  });

  it("has no delete", async () => {
    await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
    const res = await mockFetch("https://mock.test/api/v1/properties/prp_ayesha_home", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${session.getAccessToken()}` },
    });
    expect(res.ok).toBe(false);
    expect(await propertiesApi.get("prp_ayesha_home")).toMatchObject({ name: "Home" });
  });

  it("lists the cameras of one property", async () => {
    await signIn("ayesha@example.com", SEED_PASSWORDS.homeowner);
    expect((await listCameras("prp_ayesha_home")).length).toBe(2);
    expect(await listCameras("prp_ayesha_parents")).toEqual([]);
    expect((await listCameras()).length).toBe(2);
  });
});

describe("property form rules", () => {
  it("accepts a normal property and rejects extra fields", () => {
    expect(propertySchema.safeParse({ name: "Home", address: "House 1, Street 2", city: "Lahore" }).success).toBe(true);
    expect(propertySchema.safeParse({ name: "Home", address: "House 1, Street 2", city: "Lahore", owner_id: "x" }).success).toBe(false);
  });

  it("limits the lengths", () => {
    const result = propertySchema.safeParse({ name: "a".repeat(101), address: "House 1", city: "Lahore" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe("Use at most 100 characters.");
  });
});
