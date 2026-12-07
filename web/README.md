# Secure Vision AI — Web

Next.js (App Router, TypeScript, Tailwind) web app for Administrators and Homeowners.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server at http://localhost:3000 |
| `npm test` | Vitest + React Testing Library (always against the mock API) |
| `npm run test:watch` | Tests in watch mode |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript checks |
| `npm run build` | Production build |

## API mode: mock or live

Copy `.env.example` to `.env.local`. One setting picks the API:

- `NEXT_PUBLIC_API_MODE=mock`: [Mock Service Worker](https://mswjs.io) answers API calls
  inside the browser. No backend is needed. The mock follows the same rules as the real
  backend (lockout, token expiry, role checks), so screens can be built and tested first.
- `NEXT_PUBLIC_API_MODE=live`: calls go to the FastAPI backend at
  `NEXT_PUBLIC_API_BASE_URL`.

`NEXT_PUBLIC_*` values are baked in at build time, so rebuild after changing them.

The mock is a development stand-in. A feature is only done when the FastAPI backend
implements the same contract.

## Mock accounts (mock mode only)

| Email | Password | Role | Notes |
|---|---|---|---|
| admin@securevision.test | `Admin@12345` | Administrator | |
| ayesha@example.com | `Homeowner@123` | Homeowner | active |
| bilal@example.com | `Homeowner@123` | Homeowner | 2FA on: add the secret `JBSWY3DPEHPK3PXP` to an authenticator app |
| sara@example.com | `Homeowner@123` | Homeowner | deactivated (sign-in is refused) |

Mock data is stored in the browser's localStorage (`sv-mock-db-v1`), so it survives reloads.
Clear site data in the browser to start from the seed data again.

## Code layout

```
src/
  app/            routes (App Router)
  components/     shared UI and layout components
  features/       one folder per area (auth, account, homeowners, ...)
  lib/api/        typed API client, error types, contract types, endpoint functions
  lib/auth/       in-memory access-token store
  lib/config.ts   validated environment settings
  mocks/          MSW handlers (shared by the browser mock and the tests)
  test/           test helpers
```

## API client rules

- Screens call functions in `lib/api/endpoints/*`, never `fetch` directly.
- The access token is kept in memory only. The refresh token is an httpOnly cookie set by
  the backend. On a 401 the client refreshes once and retries.
- Errors are thrown as `ApiError` with a `code` (for example `ACCOUNT_LOCKED`).
- No API response type may contain an RTSP URL or camera credentials.
