import { vi } from "vitest";

/**
 * Stand-in for next/navigation in tests (jsdom has no App Router runtime).
 * Tests set `nav.searchParams` / `nav.params` and assert on `nav.push` etc.
 */
export const nav = {
  pathname: "/",
  searchParams: new URLSearchParams(),
  params: {} as Record<string, string>,
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
};

export function resetNav(): void {
  nav.pathname = "/";
  nav.searchParams = new URLSearchParams();
  nav.params = {};
  nav.push.mockReset();
  nav.replace.mockReset();
  nav.back.mockReset();
  nav.refresh.mockReset();
  nav.prefetch.mockReset();
}

/** Sets the current URL seen by usePathname/useSearchParams. */
export function setUrl(url: string): void {
  const parsed = new URL(url, "http://localhost");
  nav.pathname = parsed.pathname;
  nav.searchParams = parsed.searchParams;
}

export const navigationMock = {
  useRouter: () => nav,
  usePathname: () => nav.pathname,
  useSearchParams: () => nav.searchParams,
  useParams: () => nav.params,
  redirect: (url: string) => {
    nav.replace(url);
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
};
