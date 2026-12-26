import { session } from "@/lib/api";
import { changePassword, getMe, updateProfile } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/errors";
import type { LoginResponse } from "@/lib/api/types";
import { changePasswordSchema, passwordProblem, profileSchema } from "@/lib/validation/account";
import { clock, mockFetch, resetMockDb, SEED_PASSWORDS } from "@/mocks/server";

async function login(email: string, password: string): Promise<LoginResponse> {
  const res = await mockFetch("https://mock.test/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  return (await res.json()) as LoginResponse;
}

async function signInAyesha(): Promise<string> {
  const body = await login("ayesha@example.com", SEED_PASSWORDS.homeowner);
  if (body.status !== "ok") throw new Error("expected ok");
  session.setAccessToken(body.access_token);
  return body.access_token;
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
  }
  throw new Error("expected an ApiError");
}

beforeEach(() => {
  const now = 1_800_000_000_000;
  clock.now = () => now;
  resetMockDb();
  session.setAccessToken(null);
});

describe("profile (UP-05)", () => {
  it("saves a new full name and phone", async () => {
    await signInAyesha();
    const res = await updateProfile({ full_name: "  Ayesha K. Khan ", phone: "+92 301 7654321" });
    expect(res.user).toMatchObject({ full_name: "Ayesha K. Khan", phone: "+92 301 7654321" });
    expect((await getMe()).user.full_name).toBe("Ayesha K. Khan");
  });

  it("refuses an invalid name or phone with field messages", async () => {
    await signInAyesha();
    const error = await failure(updateProfile({ full_name: "A", phone: "abc" }));
    expect(error.status).toBe(422);
    expect(error.details).toMatchObject({
      fields: {
        full_name: "Enter the full name (at least 2 characters).",
        phone: "Enter a valid phone number, e.g. +92 300 1234567.",
      },
    });
  });

  it("does not let users change their own email", async () => {
    await signInAyesha();
    const error = await failure(updateProfile({ email: "new@example.com" } as never));
    expect(error.details).toMatchObject({ fields: { email: "Only an Administrator can change your email address." } });
    expect((await getMe()).user.email).toBe("ayesha@example.com");
  });

  it("requires a phone for Homeowners", () => {
    expect(profileSchema(true).safeParse({ full_name: "Ayesha", phone: "" }).success).toBe(false);
    expect(profileSchema(false).safeParse({ full_name: "Admin", phone: "" }).success).toBe(true);
  });
});

describe("change password (UP-05)", () => {
  it("changes the password, keeps this phone signed in and signs out other devices", async () => {
    const other = await login("ayesha@example.com", SEED_PASSWORDS.homeowner);
    if (other.status !== "ok") throw new Error("expected ok");
    await signInAyesha();

    await changePassword({ current_password: SEED_PASSWORDS.homeowner, new_password: "NewPass123" });
    expect((await getMe()).user.email).toBe("ayesha@example.com");

    const otherMe = await mockFetch("https://mock.test/api/v1/me", {
      headers: { Authorization: `Bearer ${other.access_token}` },
    });
    expect(otherMe.status).toBe(401);
    expect((await login("ayesha@example.com", SEED_PASSWORDS.homeowner)).status).toBeUndefined();
    expect((await login("ayesha@example.com", "NewPass123")).status).toBe("ok");
  });

  it("refuses a wrong current password without counting it toward the lockout", async () => {
    await signInAyesha();
    for (let i = 0; i < 6; i++) {
      const error = await failure(changePassword({ current_password: "wrong-pass1", new_password: "NewPass123" }));
      expect(error.code).toBe("INVALID_CURRENT_PASSWORD");
      expect(error.details).toMatchObject({ fields: { current_password: "Your current password is not correct." } });
    }
    expect((await login("ayesha@example.com", SEED_PASSWORDS.homeowner)).status).toBe("ok");
  });

  it("checks the password policy and refuses the same password", async () => {
    await signInAyesha();
    const weak = await failure(changePassword({ current_password: SEED_PASSWORDS.homeowner, new_password: "short1" }));
    expect(weak.details).toMatchObject({ fields: { new_password: "Use at least 8 characters." } });
    const same = await failure(
      changePassword({ current_password: SEED_PASSWORDS.homeowner, new_password: SEED_PASSWORDS.homeowner }),
    );
    expect(same.details).toMatchObject({ fields: { new_password: "Choose a password different from your current one." } });
  });

  it("uses the web password rules", () => {
    expect(passwordProblem("abcdefgh")).toBe("Include at least one number.");
    expect(passwordProblem("12345678")).toBe("Include at least one letter.");
    expect(passwordProblem("a".repeat(128) + "1")).toBe("Use at most 128 characters.");
    expect(passwordProblem("Secure123")).toBeNull();
    const mismatch = changePasswordSchema.safeParse({
      current_password: "Old12345",
      new_password: "New12345",
      confirm_password: "New12346",
    });
    expect(mismatch.success).toBe(false);
    expect(mismatch.error?.issues[0]).toMatchObject({ path: ["confirm_password"], message: "The passwords do not match." });
  });
});
