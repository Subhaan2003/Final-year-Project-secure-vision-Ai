import { describe, expect, it } from "vitest";
import { apiUrl, DEFAULT_API_BASE_URL, parseConfig } from "./config";

describe("parseConfig", () => {
  it("defaults to mock mode on the site's own address (no localhost on a hosted build)", () => {
    expect(parseConfig({}, "https://secure-vision.vercel.app")).toEqual({
      apiMode: "mock",
      apiBaseUrl: "https://secure-vision.vercel.app/api/v1",
    });
  });

  it("live mode without a base URL uses the local FastAPI backend", () => {
    expect(parseConfig({ NEXT_PUBLIC_API_MODE: "live" }, "https://x.test")).toEqual({
      apiMode: "live",
      apiBaseUrl: DEFAULT_API_BASE_URL,
    });
  });

  it("hosted live mode calls this site's /api (forwarded to the backend), never the backend directly", () => {
    const env = { NEXT_PUBLIC_API_MODE: "live", NEXT_PUBLIC_SITE_URL: "https://secure-vision.vercel.app/" };
    // In the browser: the address the page was opened on.
    expect(parseConfig(env, "https://secure-vision.vercel.app").apiBaseUrl).toBe(
      "https://secure-vision.vercel.app/api/v1",
    );
    expect(parseConfig(env, "https://secure-vision-git-main.vercel.app").apiBaseUrl).toBe(
      "https://secure-vision-git-main.vercel.app/api/v1",
    );
    // On the server (no window): the configured site address.
    expect(parseConfig(env, null).apiBaseUrl).toBe("https://secure-vision.vercel.app/api/v1");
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
