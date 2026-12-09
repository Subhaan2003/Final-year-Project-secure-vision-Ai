import { ApiError, toApiError } from "./errors";

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export interface RequestOptions {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  /** Send the access token and refresh it on 401. Default: true. */
  auth?: boolean;
  signal?: AbortSignal;
}

export interface ApiClientOptions {
  baseUrl: string;
  /** Current in-memory access token, or null when signed out. */
  getAccessToken: () => string | null;
  /**
   * Obtains a new access token (POST /auth/refresh with the httpOnly refresh
   * cookie). Returns null when the session cannot be renewed.
   */
  refreshAccessToken: () => Promise<string | null>;
  /** Called once refresh has failed, so the app can sign the user out. */
  onAuthFailure?: () => void;
  fetchImpl?: typeof fetch;
}

export interface ApiClient {
  request<T>(method: HttpMethod, path: string, options?: RequestOptions): Promise<T>;
  get<T>(path: string, options?: Omit<RequestOptions, "body">): Promise<T>;
  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  patch<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  put<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  delete<T>(path: string, options?: RequestOptions): Promise<T>;
}

export function createApiClient(opts: ApiClientOptions): ApiClient {
  const doFetch = opts.fetchImpl ?? ((input, init) => fetch(input, init));
  // Concurrent 401s share one refresh call instead of each starting their own.
  let refreshInFlight: Promise<string | null> | null = null;

  function refreshOnce(): Promise<string | null> {
    if (!refreshInFlight) {
      refreshInFlight = opts
        .refreshAccessToken()
        .catch(() => null)
        .finally(() => {
          refreshInFlight = null;
        });
    }
    return refreshInFlight;
  }

  function buildUrl(path: string, query?: RequestOptions["query"]): string {
    const url = new URL(`${opts.baseUrl}${path.startsWith("/") ? path : `/${path}`}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return url.toString();
  }

  async function send(
    method: HttpMethod,
    path: string,
    options: RequestOptions,
    token: string | null,
  ): Promise<Response> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    try {
      return await doFetch(buildUrl(path, options.query), {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        // Needed so the browser sends the httpOnly refresh cookie to the API.
        credentials: "include",
        signal: options.signal,
      });
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
      throw new ApiError(0, "NETWORK_ERROR", "Cannot reach the server. Check your connection.");
    }
  }

  async function parse<T>(response: Response): Promise<T> {
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    let body: unknown = undefined;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = undefined;
      }
    }
    if (!response.ok) throw toApiError(response.status, body);
    return body as T;
  }

  async function request<T>(
    method: HttpMethod,
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    const useAuth = options.auth ?? true;
    const token = useAuth ? opts.getAccessToken() : null;
    let response = await send(method, path, options, token);

    if (response.status === 401 && useAuth) {
      // If another request already refreshed while this one was in flight,
      // reuse that token instead of starting a second refresh.
      const current = opts.getAccessToken();
      const newToken = current && current !== token ? current : await refreshOnce();
      if (!newToken) {
        opts.onAuthFailure?.();
        return parse<T>(response);
      }
      response = await send(method, path, options, newToken);
      if (response.status === 401) opts.onAuthFailure?.();
    }
    return parse<T>(response);
  }

  return {
    request,
    get: (path, options) => request("GET", path, options),
    post: (path, body, options) => request("POST", path, { ...options, body }),
    patch: (path, body, options) => request("PATCH", path, { ...options, body }),
    put: (path, body, options) => request("PUT", path, { ...options, body }),
    delete: (path, options) => request("DELETE", path, options),
  };
}
