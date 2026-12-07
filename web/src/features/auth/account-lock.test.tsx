import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiUrl } from "@/lib/config";
import { clock, MINUTE } from "@/mocks/clock";
import { getDb, SEED_PASSWORDS } from "@/mocks/db";
import { nav, setUrl } from "@/test/navigation";
import { renderWithProviders } from "@/test/render";
import { AccountLocked } from "./account-locked";
import { LoginForm } from "./login-form";

const login = (password: string, email = "ayesha@example.com") =>
  fetch(apiUrl("/auth/login"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  }).then(async (r) => ({ status: r.status, body: await r.json() }));

const ayesha = () => getDb().users.find((u) => u.id === "usr_ayesha")!;

describe("account lockout rule (UP-08, mock API)", () => {
  it("locks for 15 minutes on the 5th failed attempt", async () => {
    for (let i = 0; i < 4; i++) expect((await login("wrong-pass1")).status).toBe(401);
    const fifth = await login("wrong-pass1");
    expect(fifth.status).toBe(423);
    expect(fifth.body.error.code).toBe("ACCOUNT_LOCKED");
    const lockedUntil = Date.parse(fifth.body.error.details.locked_until);
    expect(Math.abs(lockedUntil - (clock.now() + 15 * MINUTE))).toBeLessThan(1000);
  });

  it("refuses even the correct password while locked", async () => {
    for (let i = 0; i < 5; i++) await login("wrong-pass1");
    expect((await login(SEED_PASSWORDS.homeowner)).status).toBe(423);
    clock.advance(14 * MINUTE);
    expect((await login(SEED_PASSWORDS.homeowner)).status).toBe(423);
  });

  it("unlocks automatically after 15 minutes", async () => {
    for (let i = 0; i < 5; i++) await login("wrong-pass1");
    clock.advance(15 * MINUTE);
    expect((await login(SEED_PASSWORDS.homeowner)).status).toBe(200);
    expect(ayesha().locked_until).toBeNull();
  });

  it("a successful sign-in resets the failure count", async () => {
    for (let i = 0; i < 4; i++) await login("wrong-pass1");
    expect((await login(SEED_PASSWORDS.homeowner)).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await login("wrong-pass1")).status).toBe(401);
  });

  it("counts failures per account", async () => {
    for (let i = 0; i < 4; i++) await login("wrong-pass1");
    for (let i = 0; i < 4; i++) await login("wrong-pass1", "admin@securevision.test");
    expect((await login(SEED_PASSWORDS.homeowner)).status).toBe(200);
  });
});

describe("LoginForm on a locked account", () => {
  it("goes to the locked screen with the unlock time", async () => {
    ayesha().failed_login_count = 4;
    const { user } = renderWithProviders(<LoginForm />);
    await user.type(screen.getByLabelText("Email"), "ayesha@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong-pass1");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalled());
    const url = new URL(nav.push.mock.calls[0][0] as string, "http://localhost");
    expect(url.pathname).toBe("/account-locked");
    const until = Date.parse(url.searchParams.get("until")!);
    expect(Math.abs(until - (clock.now() + 15 * MINUTE))).toBeLessThan(2000);
  });
});

describe("AccountLocked screen (UP-08)", () => {
  afterEach(() => vi.useRealTimers());

  it("shows minutes left and when to try again", () => {
    vi.useFakeTimers({ now: new Date("2026-12-08T10:00:00Z") });
    setUrl(`/account-locked?until=${encodeURIComponent("2026-12-08T10:15:00Z")}`);
    renderWithProviders(<AccountLocked />);
    expect(screen.getByText(/5 failed sign-in attempts/)).toBeInTheDocument();
    expect(screen.getByText(/Try again in 15 minutes/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Reset password" })).toHaveAttribute("href", "/forgot-password");
  });

  it("counts down and says when the lock has ended", () => {
    vi.useFakeTimers({ now: new Date("2026-12-08T10:14:00Z") });
    setUrl(`/account-locked?until=${encodeURIComponent("2026-12-08T10:15:00Z")}`);
    renderWithProviders(<AccountLocked />);
    expect(screen.getByText(/Try again in 1 minute /)).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(61_000);
    });
    expect(screen.getByText("The lock has ended. You can try signing in again.")).toBeInTheDocument();
  });

  it("falls back to a generic message without a valid time", () => {
    setUrl("/account-locked?until=garbage");
    renderWithProviders(<AccountLocked />);
    expect(screen.getByText("Please try again in 15 minutes.")).toBeInTheDocument();
  });
});
