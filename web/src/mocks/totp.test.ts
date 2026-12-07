import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, hotp, otpauthUri, totpAt, verifyTotp } from "./totp";

// RFC 6238 Appendix B test secret ("12345678901234567890" as ASCII).
const RFC_SECRET = base32Encode(new TextEncoder().encode("12345678901234567890"));

describe("TOTP (RFC 6238)", () => {
  it("round-trips base32", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255, 128, 64]);
    expect(Array.from(base32Decode(base32Encode(bytes)))).toEqual(Array.from(bytes));
    expect(RFC_SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  });

  it("matches the RFC 4226 HOTP test values", async () => {
    const key = base32Decode(RFC_SECRET);
    const expected = ["755224", "287082", "359152", "969429", "338314"];
    for (let i = 0; i < expected.length; i++) {
      expect(await hotp(key, i)).toBe(expected[i]);
    }
  });

  it("matches the RFC 6238 SHA-1 test vectors (last 6 digits)", async () => {
    const vectors: [number, string][] = [
      [59, "94287082"],
      [1111111109, "07081804"],
      [1111111111, "14050471"],
      [1234567890, "89005924"],
      [2000000000, "69279037"],
    ];
    for (const [seconds, code] of vectors) {
      expect(await totpAt(RFC_SECRET, seconds * 1000)).toBe(code.slice(-6));
    }
  });

  it("accepts codes within one 30-second step and rejects older ones", async () => {
    const now = 1_700_000_000_000;
    const current = await totpAt(RFC_SECRET, now);
    expect(await verifyTotp(RFC_SECRET, current, now)).toBe(true);
    expect(await verifyTotp(RFC_SECRET, await totpAt(RFC_SECRET, now - 30_000), now)).toBe(true);
    expect(await verifyTotp(RFC_SECRET, await totpAt(RFC_SECRET, now - 90_000), now)).toBe(false);
    expect(await verifyTotp(RFC_SECRET, "12345", now)).toBe(false);
    expect(await verifyTotp(RFC_SECRET, "abcdef", now)).toBe(false);
  });

  it("builds an otpauth URI for authenticator apps", () => {
    expect(otpauthUri("ABC", "a@b.test")).toBe(
      "otpauth://totp/Secure%20Vision%20AI%3Aa%40b.test?secret=ABC&issuer=Secure%20Vision%20AI&algorithm=SHA1&digits=6&period=30",
    );
  });
});
