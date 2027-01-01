# Secure Vision AI — Web

Next.js (App Router, TypeScript, Tailwind) web app for Administrators and Homeowners.

## How to run

You need Node.js 24.15 or newer. In a terminal:

```bash
cd web
npm install          # first time only
npm run dev
```

Open **http://localhost:3000** and sign in with a mock account (no backend needed):

| Role | Email | Password |
|---|---|---|
| Administrator | `admin@securevision.test` | `Admin@12345` |
| Homeowner | `ayesha@example.com` | `Homeowner@123` |

Use the **sun / moon / screen** buttons in the top bar to switch Light, Dark or System theme.
Emails (password reset, new Homeowner links) appear at **http://localhost:3000/dev/mailbox**
(mock mode only; open it by URL, no page links to it).
Run the tests with `npm test`.

To change the login background, replace web/public/images/login-background.jpg
(keep the same file name; then rebuild or redeploy). If the file is missing, the login page
uses a plain dark background. All sign-in pages (login, 2FA, forgot, reset and set password)
always use the dark glass look, in both light and dark mode.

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
  `NEXT_PUBLIC_API_BASE_URL` (default `http://localhost:8000/api/v1`).

With no `.env.local` at all the app runs in mock mode and needs no backend.

`NEXT_PUBLIC_*` values are baked in at build time, so rebuild after changing them.

To run in live mode, start the backend first (see [backend/README.md](../backend/README.md)),
set `NEXT_PUBLIC_API_MODE=live` in `.env.local` and restart `npm run dev`. In live mode:

- sign in with real accounts: make the Administrator with `python -m app.cli create-admin`, then
  add Homeowners in the web app. The mock accounts below do not work;
- `/dev/mailbox` does not exist (page not found); read emails with
  `python -m app.cli outbox` in the backend folder (or in the real inbox when the backend
  uses `EMAIL_MODE=smtp`);
- camera status comes from the [on-premises service](../onprem/README.md) or, without a real camera, from the
  simulator (`python scripts/onprem_simulator.py` in the backend folder), and live
  view plays the real video from the computer at home (HLS, with `hls.js`), or says why there is none;
- events and their snapshots come from the backend; until the AI exists, send test events with
  `python scripts/onprem_simulator.py --send-events <camera-id>` (they are tagged "Simulated");
- incidents and notifications come from the backend too. Notifications are in-app only: the menu
  shows how many are unread and looks for new ones every 30 seconds;
- zones are drawn on a real picture of the camera, straight from the computer at home. Without one there is an
  empty, labelled area with the reason;
- the dashboard, analytics, evidence retention and system health are calculated by the backend.
  Days follow the browser's time zone. Where simulated events are counted, the page says how many;
- no page uses demo data.

The mock is a development stand-in. A feature is only done when the FastAPI backend
implements the same contract.

## Deploy to Vercel

The live web app and the backend run on Azure (see [Docker image](#docker-image) below). The
Vercel site is separate and Azure deployments do not change it. Use **mock mode** on Vercel for a
demo without the backend.

In Vercel, choose **Add New → Project**, import this GitHub repository and set:

| Setting | Value |
|---|---|
| Production branch | `main` |
| Root Directory | `web` |
| Framework Preset | Next.js |
| Build / Install / Output commands | leave the defaults (`npm run build`, `npm install`, `.next`) |
| Node.js version | 24.x |

Environment variables (Settings → Environment Variables). They are built into the app, so
**redeploy after every change**.

| Variable | Mock mode (no backend) | Live mode (with the Azure backend) |
|---|---|---|
| `NEXT_PUBLIC_API_MODE` | `mock` | `live` |
| `NEXT_PUBLIC_SITE_URL` | not set | the Vercel address, e.g. `https://secure-vision.vercel.app` |
| `BACKEND_URL` | not set | the public address of the backend, e.g. `https://api.example.com` (server-only, no `/api` at the end) |
| `NEXT_PUBLIC_API_BASE_URL` | not set | **not set** (only for local development) |

How live mode works on Vercel: the browser calls `/api/...` on the Vercel address, and
`next.config.ts` forwards it to `BACKEND_URL`. The browser never sees the backend address,
and the refresh cookie stays on the Vercel site. Never add Supabase values to Vercel; they
belong only to the backend (see [backend/README.md](../backend/README.md), "Secrets").

Mock accounts (below) work only in mock mode.

## Docker image

`web/Dockerfile` builds a small image for Azure Container Apps (Node 24, non-root user, port
3000). Vercel does not use it.

The settings are fixed **during the build**, so changing one means building a new image. They are
public values; never pass a secret as a build argument.

| Build argument | Mock mode | Live mode |
|---|---|---|
| `NEXT_PUBLIC_API_MODE` | `mock` (default) | `live` |
| `NEXT_PUBLIC_SITE_URL` | not set | the web app's public address |
| `BACKEND_URL` | not set | the backend's public address, without `/api` at the end |

`.env.local` and other `.env` files are never copied into the image. To try it on your computer
with demo data, from the repository root:

```bash
docker build -t securevision-web web
docker run --rm -p 3100:3000 securevision-web
```

Then open http://localhost:3100/login.

Every push to `main` runs the tests, builds the live image and deploys it to Azure, after the API
(changes to only `.md` files or `docs/` are skipped). Only the image changes: new settings or
secrets must be added in Azure by hand **before** merging code that needs them. Details:
[Automatic deployment](../backend/README.md#automatic-deployment).

## Mock accounts (mock mode only)

| Email | Password | Role | Notes |
|---|---|---|---|
| admin@securevision.test | `Admin@12345` | Administrator | |
| ayesha@example.com | `Homeowner@123` | Homeowner | active |
| bilal@example.com | `Homeowner@123` | Homeowner | 2FA on: add the secret `JBSWY3DPEHPK3PXP` to an authenticator app |
| sara@example.com | `Homeowner@123` | Homeowner | deactivated (sign-in is refused) |

Mock data is stored in the browser's localStorage (`sv-mock-db-v2`), so it survives reloads.
Use **Reset mock data** on `/dev/mailbox` (or clear site data) to start from the seed data again.

Mock-only behaviour to know about:

- **Emails** (password reset, set-password links) are captured at `/dev/mailbox`.
- **Camera simulation** on `/dev/mailbox`: make a camera offline, give it a wrong password,
  or interrupt its live stream for 6 seconds to see status changes and reconnection.
- **Live video**: feeds show a moving grey demo picture with a small "Demo video" tag, in the same player
  that plays the real video in live mode.
- **Camera connection test (CM-03)**: the mock imitates the on-premises machine and answers
  after about 2 seconds. A host containing `unreachable` or ending in `.invalid` times out,
  the camera password `wrong` is rejected, and anything else connects. These results are
  simulated; the real test runs on the on-premises machine.
- The refresh-token cookie is not `HttpOnly` in mock mode (MSW cannot set that flag). The
  FastAPI backend must set `HttpOnly; Secure; SameSite`.
- Camera credentials are kept in plain text in the mock's in-memory store. The FastAPI backend
  must store them encrypted and never return them.

## Routes

| Route | Who | Story |
|---|---|---|
| `/login`, `/login/2fa` | public | UP-01, UP-10 |
| `/forgot-password`, `/reset-password`, `/set-password` | public | UP-07, UP-02 |
| `/account-locked` | public | UP-08 |
| `/` | redirects by role | UP-03 |
| `/account/profile`, `/account/password`, `/account/security` | both roles | UP-05, UP-10 |
| `/admin/homeowners`, `/admin/homeowners/new`, `/admin/homeowners/[id]` | Administrator | UP-02, UP-09 |
| `/admin/settings`, `/admin/audit-log` | Administrator | UP-06, UP-02 |
| `/homeowner/properties`, `/homeowner/properties/new`, `/homeowner/properties/[id]` | Homeowner | UP-04 |
| `/homeowner/cameras`, `/homeowner/cameras/new`, `/homeowner/cameras/[id]` | Homeowner | CM-01–04, CM-06–10 |
| `/homeowner/cameras/[id]/ai` | Homeowner | CM-05 |
| `/homeowner/live`, `/homeowner/live/[id]` | Homeowner | LM-01, LM-02, LM-04–08 |
| `/homeowner/zones` | Homeowner | UE-01, UE-02, UE-06–09, SA-01, PD-05 |
| `/homeowner/ai-settings` | Homeowner | PD-04, PD-06, SA-08 |
| `/homeowner/events`, `/homeowner/events/[id]` | Homeowner | EE-01–04, EE-06, EE-07, SA-06, SA-07, FS-07 |
| `/homeowner/incidents`, `/homeowner/incidents/[id]` | Homeowner | IM-01–08 |
| `/homeowner/notifications`, `/homeowner/notifications/settings` | Homeowner | NA-01–07 (in-app only) |
| `/homeowner/dashboard` | Homeowner | DR-01, DR-02 |
| `/homeowner/analytics` | Homeowner | DR-02, DR-03 |
| `/homeowner/retention` | Homeowner | EE-08 |
| `/admin/system-health` | Administrator | DR-04 |
| `/dev/mailbox` | mock mode only | dev aid |

In mock mode the events, incidents and reports are generated in the browser (`src/mocks/preview/`), and
their images are drawn placeholders, not real footage.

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
