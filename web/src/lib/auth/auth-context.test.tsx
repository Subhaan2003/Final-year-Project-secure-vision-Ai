import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiUrl } from "@/lib/config";
import { http, HttpResponse } from "msw";
import { getDb } from "@/mocks/db";
import { issueAccessToken } from "@/mocks/http";
import { server } from "@/mocks/node";
import { renderWithProviders, signInAs } from "@/test/render";
import { safeNextPath } from "./redirect";
import { tokenStore } from "./token-store";
import { useAuth } from "./auth-context";

function Probe() {
  const { status, me, signOutReason } = useAuth();
  return (
    <p data-testid="probe">
      {status}|{me?.user.email ?? "-"}|{signOutReason ?? "-"}
    </p>
  );
}
const probe = () => screen.getByTestId("probe").textContent;

describe("AuthProvider (UP-01 session handling)", () => {
  afterEach(() => vi.useRealTimers());

  it("is signed out when there is no token and no refresh cookie", async () => {
    renderWithProviders(<Probe />);
    await waitFor(() => expect(probe()).toBe("signedOut|-|-"));
  });

  it("loads the user when an access token exists", async () => {
    signInAs("usr_ayesha");
    renderWithProviders(<Probe />);
    await waitFor(() => expect(probe()).toBe("signedIn|ayesha@example.com|-"));
  });

  it("restores the session through /auth/refresh after a page reload", async () => {
    // Node has no cookie jar, so stand in for the browser sending the
    // refresh cookie: the refresh endpoint issues a token for Ayesha.
    const ayesha = getDb().users.find((u) => u.id === "usr_ayesha")!;
    const refresh = vi.fn(() => HttpResponse.json(issueAccessToken(ayesha)));
    server.use(http.post(apiUrl("/auth/refresh"), refresh));
    renderWithProviders(<Probe />);
    await waitFor(() => expect(probe()).toBe("signedIn|ayesha@example.com|-"));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(tokenStore.get()).toBeTruthy();
  });

  it("marks the session as expired when the API can no longer refresh", async () => {
    signInAs("usr_ayesha");
    renderWithProviders(<Probe />);
    await waitFor(() => expect(probe()).toMatch(/^signedIn/));
    act(() => tokenStore.clear());
    expect(probe()).toBe("signedOut|-|expired");
  });

  it("signs out after the idle timeout from the platform settings", async () => {
    getDb().settings.session_idle_timeout_minutes = 15;
    signInAs("usr_ayesha");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderWithProviders(<Probe />);
    await waitFor(() => expect(probe()).toMatch(/^signedIn/));

    await act(async () => vi.advanceTimersByTimeAsync(14 * 60_000));
    expect(probe()).toMatch(/^signedIn/);
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    await waitFor(() => expect(probe()).toBe("signedOut|-|idle"));
    expect(tokenStore.get()).toBeNull();
  });

  it("activity resets the idle timer", async () => {
    signInAs("usr_ayesha"); // default timeout: 30 minutes
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderWithProviders(<Probe />);
    await waitFor(() => expect(probe()).toMatch(/^signedIn/));

    await act(async () => vi.advanceTimersByTimeAsync(20 * 60_000));
    act(() => {
      window.dispatchEvent(new Event("keydown"));
    });
    await act(async () => vi.advanceTimersByTimeAsync(20 * 60_000));
    expect(probe()).toMatch(/^signedIn/);
    await act(async () => vi.advanceTimersByTimeAsync(11 * 60_000));
    await waitFor(() => expect(probe()).toBe("signedOut|-|idle"));
  });
});

describe("safeNextPath", () => {
  it("allows same-site paths only", () => {
    expect(safeNextPath("/admin/settings?x=1")).toBe("/admin/settings?x=1");
    expect(safeNextPath(null)).toBeNull();
    expect(safeNextPath("")).toBeNull();
    expect(safeNextPath("https://evil.test")).toBeNull();
    expect(safeNextPath("//evil.test")).toBeNull();
    expect(safeNextPath("/\\evil.test")).toBeNull();
  });
});
