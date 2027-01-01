import { base32Decode, hmacSha1, hotp, sha1, totpAt, verifyTotp } from "@/mocks/totp";

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const ascii = (s: string) => new Uint8Array(Array.from(s, (c) => c.charCodeAt(0)));

describe("SHA-1 and HMAC-SHA1", () => {
  it("match the standard test values", () => {
    expect(hex(sha1(ascii("abc")))).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
    expect(hex(sha1(ascii("")))).toBe("da39a3ee5e6b4b0d3255bfef95601890afd80709");
    expect(hex(sha1(ascii("a".repeat(1000))))).toBe("291e9a6c66994949b57ba5e650361e98fc36b1ba");
    // RFC 2202 test case 2
    expect(hex(hmacSha1(ascii("Jefe"), ascii("what do ya want for nothing?")))).toBe(
      "effcdf6ae5eb2fa2d27416d5f184df9c259a7c79",
    );
  });
});

describe("TOTP (RFC 6238)", () => {
  // RFC 6238 appendix B: secret "12345678901234567890", 8 digits.
  const key = ascii("12345678901234567890");
  it.each([
    [59, "94287082"],
    [1111111109, "07081804"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
  ])("time %i gives %s", (seconds, code) => {
    expect(hotp(key, Math.floor(seconds / 30), 8)).toBe(code);
  });

  it("decodes base32 secrets", () => {
    expect(hex(base32Decode("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"))).toBe(hex(key));
  });

  it("accepts the current code and one step of drift, nothing else", () => {
    const secret = "JBSWY3DPEHPK3PXP";
    const now = 1_800_000_000_000;
    expect(verifyTotp(secret, totpAt(secret, now), now)).toBe(true);
    expect(verifyTotp(secret, totpAt(secret, now - 30_000), now)).toBe(true);
    expect(verifyTotp(secret, totpAt(secret, now - 90_000), now)).toBe(false);
    expect(verifyTotp(secret, "12345", now)).toBe(false);
  });
});
