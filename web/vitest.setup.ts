import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { createElement, type AnchorHTMLAttributes } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, vi } from "vitest";
import { tokenStore } from "@/lib/auth/token-store";
import { clock } from "@/mocks/clock";
import { resetDb } from "@/mocks/db";
import { server } from "@/mocks/node";
import { resetNav } from "@/test/navigation";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).navigationMock);
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) =>
    createElement("a", { href, ...rest }, children),
}));

// Any API call without a mock handler fails the test instead of leaking out.
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => {
  clock.reset();
  resetDb();
  tokenStore.clear();
  resetNav();
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());
