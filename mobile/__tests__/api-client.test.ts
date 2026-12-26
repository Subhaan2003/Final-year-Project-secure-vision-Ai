import { createApiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

function fakeFetch(status: number, body?: unknown) {
  return jest.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status }),
  );
}

it("sends the access token and JSON body", async () => {
  const fetchImpl = fakeFetch(200, { ok: true });
  const client = createApiClient({ baseUrl: "https://api.test/api/v1", getAccessToken: () => "abc", fetchImpl });
  await client.post("/me/thing", { a: 1 });
  const [url, init] = fetchImpl.mock.calls[0];
  expect(url).toBe("https://api.test/api/v1/me/thing");
  expect(init?.method).toBe("POST");
  expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer abc");
  expect(init?.body).toBe('{"a":1}');
});

it("leaves the token out when auth is false", async () => {
  const fetchImpl = fakeFetch(200, {});
  const client = createApiClient({ baseUrl: "https://api.test", getAccessToken: () => "abc", fetchImpl });
  await client.post("/auth/login", {}, { auth: false });
  expect((fetchImpl.mock.calls[0][1]?.headers as Record<string, string>).Authorization).toBeUndefined();
});

it("turns the backend error shape into an ApiError", async () => {
  const fetchImpl = fakeFetch(423, { error: { code: "ACCOUNT_LOCKED", message: "Locked.", details: { x: 1 } } });
  const client = createApiClient({ baseUrl: "https://api.test", getAccessToken: () => null, fetchImpl });
  await expect(client.get("/x")).rejects.toMatchObject({ status: 423, code: "ACCOUNT_LOCKED", details: { x: 1 } });
});

it("reports a 401 so the app can sign out", async () => {
  const onUnauthorized = jest.fn();
  const client = createApiClient({
    baseUrl: "https://api.test",
    getAccessToken: () => "old",
    onUnauthorized,
    fetchImpl: fakeFetch(401, { error: { code: "UNAUTHORIZED", message: "Please sign in." } }),
  });
  await expect(client.get("/me")).rejects.toBeInstanceOf(ApiError);
  expect(onUnauthorized).toHaveBeenCalledTimes(1);
});

it("gives a clear message when the server cannot be reached", async () => {
  const client = createApiClient({
    baseUrl: "https://api.test",
    getAccessToken: () => null,
    fetchImpl: jest.fn(async () => {
      throw new TypeError("Network request failed");
    }),
  });
  await expect(client.get("/me")).rejects.toMatchObject({ code: "NETWORK_ERROR" });
});

it("returns nothing for 204", async () => {
  const client = createApiClient({ baseUrl: "https://api.test", getAccessToken: () => null, fetchImpl: fakeFetch(204) });
  await expect(client.post("/auth/logout")).resolves.toBeUndefined();
});
