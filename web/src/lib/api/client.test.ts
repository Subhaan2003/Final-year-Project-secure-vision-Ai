import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "@/mocks/node";
import { createApiClient, type ApiClientOptions } from "./client";
import { ApiError } from "./errors";

const BASE = "http://api.test/api/v1";

function makeClient(overrides: Partial<ApiClientOptions> = {}) {
  let token: string | null = "old-token";
  const options: ApiClientOptions = {
    baseUrl: BASE,
    getAccessToken: () => token,
    refreshAccessToken: vi.fn(async () => {
      token = "new-token";
      return token;
    }),
    onAuthFailure: vi.fn(),
    ...overrides,
  };
  return { client: createApiClient(options), options };
}

/** Endpoint that only accepts "Bearer new-token", like an API after token expiry. */
function protectedEndpoint(onHit?: () => void) {
  return http.get(`${BASE}/me`, ({ request }) => {
    onHit?.();
    if (request.headers.get("Authorization") !== "Bearer new-token") {
      return HttpResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Token expired" } },
        { status: 401 },
      );
    }
    return HttpResponse.json({ id: 1 });
  });
}

describe("createApiClient", () => {
  it("sends JSON with the bearer token and query string, and parses the response", async () => {
    let seen: { auth: string | null; type: string | null; body: unknown; q: string | null } | null =
      null;
    server.use(
      http.post(`${BASE}/things`, async ({ request }) => {
        seen = {
          auth: request.headers.get("Authorization"),
          type: request.headers.get("Content-Type"),
          body: await request.json(),
          q: new URL(request.url).searchParams.get("page"),
        };
        return HttpResponse.json({ ok: true }, { status: 201 });
      }),
    );
    const { client } = makeClient();
    const result = await client.post<{ ok: boolean }>("/things", { name: "x" }, { query: { page: 2 } });
    expect(result).toEqual({ ok: true });
    expect(seen).toEqual({
      auth: "Bearer old-token",
      type: "application/json",
      body: { name: "x" },
      q: "2",
    });
  });

  it("omits the token when auth is false", async () => {
    let auth: string | null = "unset";
    server.use(
      http.get(`${BASE}/public`, ({ request }) => {
        auth = request.headers.get("Authorization");
        return HttpResponse.json({});
      }),
    );
    const { client } = makeClient();
    await client.get("/public", { auth: false });
    expect(auth).toBeNull();
  });

  it("returns undefined for 204 No Content", async () => {
    server.use(http.delete(`${BASE}/things/1`, () => new HttpResponse(null, { status: 204 })));
    const { client } = makeClient();
    await expect(client.delete("/things/1")).resolves.toBeUndefined();
  });

  it("throws ApiError with the server's code and message", async () => {
    server.use(
      http.post(`${BASE}/auth/login`, () =>
        HttpResponse.json(
          { error: { code: "ACCOUNT_LOCKED", message: "Account locked" } },
          { status: 423 },
        ),
      ),
    );
    const { client } = makeClient();
    const err = await client.post("/auth/login", {}, { auth: false }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 423, code: "ACCOUNT_LOCKED", message: "Account locked" });
  });

  it("throws NETWORK_ERROR when the server cannot be reached", async () => {
    server.use(http.get(`${BASE}/down`, () => HttpResponse.error()));
    const { client } = makeClient();
    await expect(client.get("/down")).rejects.toMatchObject({ status: 0, code: "NETWORK_ERROR" });
  });

  it("refreshes the token once on 401 and retries the request", async () => {
    const hits = vi.fn();
    server.use(protectedEndpoint(hits));
    const { client, options } = makeClient();
    await expect(client.get("/me")).resolves.toEqual({ id: 1 });
    expect(options.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(hits).toHaveBeenCalledTimes(2);
    expect(options.onAuthFailure).not.toHaveBeenCalled();
  });

  it("shares one refresh between concurrent 401 responses", async () => {
    server.use(protectedEndpoint());
    const { client, options } = makeClient();
    const results = await Promise.all([client.get("/me"), client.get("/me"), client.get("/me")]);
    expect(results).toEqual([{ id: 1 }, { id: 1 }, { id: 1 }]);
    expect(options.refreshAccessToken).toHaveBeenCalledTimes(1);
  });

  it("signs out and throws UNAUTHORIZED when refresh fails", async () => {
    server.use(protectedEndpoint());
    const { client, options } = makeClient({ refreshAccessToken: vi.fn(async () => null) });
    await expect(client.get("/me")).rejects.toMatchObject({ status: 401, code: "UNAUTHORIZED" });
    expect(options.onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it("treats a throwing refresh as a failed refresh", async () => {
    server.use(protectedEndpoint());
    const { client, options } = makeClient({
      refreshAccessToken: vi.fn(async () => {
        throw new Error("offline");
      }),
    });
    await expect(client.get("/me")).rejects.toMatchObject({ status: 401 });
    expect(options.onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it("does not try to refresh for unauthenticated calls", async () => {
    server.use(
      http.post(`${BASE}/auth/login`, () =>
        HttpResponse.json({ error: { code: "UNAUTHORIZED", message: "Wrong" } }, { status: 401 }),
      ),
    );
    const { client, options } = makeClient();
    await expect(client.post("/auth/login", {}, { auth: false })).rejects.toMatchObject({
      status: 401,
    });
    expect(options.refreshAccessToken).not.toHaveBeenCalled();
    expect(options.onAuthFailure).not.toHaveBeenCalled();
  });
});
