import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, type RenderOptions } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement, ReactNode } from "react";
import { expect } from "vitest";
import { makeQueryClient } from "@/app/providers";
import { AuthProvider } from "@/lib/auth/auth-context";
import { tokenStore } from "@/lib/auth/token-store";
import { getDb } from "@/mocks/db";
import { issueAccessToken } from "@/mocks/http";

/** Renders UI inside a fresh QueryClient (no retries, so errors show at once). */
export function renderWithProviders(ui: ReactElement, options?: RenderOptions) {
  const queryClient = makeQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } });
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <AuthProvider>{children}</AuthProvider>
      </QueryClientProvider>
    );
  }
  return { queryClient, user: userEvent.setup(), ...render(ui, { wrapper: Wrapper, ...options }) };
}

/** Signs a seeded user in (as if they had logged in) before rendering. */
export function signInAs(userId: string): void {
  const user = getDb().users.find((u) => u.id === userId);
  if (!user) throw new Error(`No mock user ${userId}`);
  tokenStore.set(issueAccessToken(user).access_token);
}

/** Renders as a signed-in user and waits until the session is loaded. */
export async function renderSignedIn(userId: string, ui: ReactElement) {
  signInAs(userId);
  const result = renderWithProviders(ui);
  await waitFor(() => expect(screen.queryByText("Loading…")).not.toBeInTheDocument());
  return result;
}
