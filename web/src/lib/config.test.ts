import { describe, expect, it } from "vitest";
import { apiUrl, DEFAULT_API_BASE_URL, parseConfig } from "./config";

describe("parseConfig", () => {
  it("defaults to mock mode and the local FastAPI URL", () => {
    expect(parseConfig({})).toEqual({ apiMode: "mock", apiBaseUrl: DEFAULT_API_BASE_URL });
  });

  it("switches to the live API with one setting", () => {
    const cfg = parseConfig({
      NEXT_PUBLIC_API_MODE: "live",
      NEXT_PUBLIC_API_BASE_URL: "https://api.example.com/api/v1",
    });
    expect(cfg).toEqual({ apiMode: "live", apiBaseUrl: "https://api.example.com/api/v1" });
  });

  it("strips trailing slashes from the base URL", () => {
    expect(parseConfig({ NEXT_PUBLIC_API_BASE_URL: "https://x.test/api/v1//" }).apiBaseUrl).toBe(
      "https://x.test/api/v1",
    );
  });

  it("rejects an unknown API mode", () => {
    expect(() => parseConfig({ NEXT_PUBLIC_API_MODE: "staging" })).toThrow(/Invalid web configuration/);
  });

  it("rejects a base URL that is not http(s)", () => {
    expect(() => parseConfig({ NEXT_PUBLIC_API_BASE_URL: "rtsp://camera.local/stream" })).toThrow(
      /Invalid web configuration/,
    );
    expect(() => parseConfig({ NEXT_PUBLIC_API_BASE_URL: "not a url" })).toThrow();
  });
});

describe("apiUrl", () => {
  it("joins the base URL and path with exactly one slash", () => {
    expect(apiUrl("/auth/login", "https://x.test/api/v1")).toBe("https://x.test/api/v1/auth/login");
    expect(apiUrl("auth/login", "https://x.test/api/v1")).toBe("https://x.test/api/v1/auth/login");
  });
});
