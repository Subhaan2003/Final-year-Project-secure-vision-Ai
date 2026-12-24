import { afterEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../next.config";

async function rewritesWith(backendUrl: string | undefined) {
  if (backendUrl === undefined) delete process.env.BACKEND_URL;
  else process.env.BACKEND_URL = backendUrl;
  return nextConfig.rewrites!();
}

describe("next.config rewrites (live mode on Vercel)", () => {
  afterEach(() => {
    delete process.env.BACKEND_URL;
  });

  it("adds no rewrite when BACKEND_URL is not set (mock mode, local development)", async () => {
    expect(await rewritesWith(undefined)).toEqual([]);
    expect(await rewritesWith("  ")).toEqual([]);
  });

  it("forwards this site's /api to the backend", async () => {
    expect(await rewritesWith("https://secure-vision-api.onrender.com/")).toEqual([
      { source: "/api/:path*", destination: "https://secure-vision-api.onrender.com/api/:path*" },
    ]);
  });

  it("fails the build on a wrong BACKEND_URL", async () => {
    await expect(rewritesWith("https://secure-vision-api.onrender.com/api/v1")).rejects.toThrow(/BACKEND_URL/);
    await expect(rewritesWith("secure-vision-api.onrender.com")).rejects.toThrow(/BACKEND_URL/);
  });
});

describe("next.config output", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("stays normal on Vercel and is standalone only when the Dockerfile asks for it", async () => {
    expect(nextConfig.output).toBeUndefined();
    vi.stubEnv("NEXT_OUTPUT", "standalone");
    vi.resetModules();
    expect((await import("../next.config")).default.output).toBe("standalone");
  });
});
