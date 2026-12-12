import { describe, expect, it } from "vitest";
import { gatewayAddress } from "./stream-sources";

describe("gatewayAddress", () => {
  it("reaches the backend's test-pattern gateway through the same API address", () => {
    // Local development: the backend on this computer.
    expect(gatewayAddress("/api/v1/gateway/test-pattern/c1", "http://localhost:8000/api/v1")).toBe(
      "http://localhost:8000/api/v1/gateway/test-pattern/c1",
    );
    // Hosted: this site's /api (forwarded to the backend), never the backend's own host.
    expect(gatewayAddress("/api/v1/gateway/test-pattern/c1", "https://secure-vision.vercel.app/api/v1")).toBe(
      "https://secure-vision.vercel.app/api/v1/gateway/test-pattern/c1",
    );
  });

  it("uses a full gateway URL (e.g. MediaMTX) as it is", () => {
    expect(gatewayAddress("https://gw.example.com/whep/c1", "https://secure-vision.vercel.app/api/v1")).toBe(
      "https://gw.example.com/whep/c1",
    );
  });
});
