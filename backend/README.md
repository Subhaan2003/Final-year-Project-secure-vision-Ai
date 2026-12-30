# Secure Vision AI — Backend

FastAPI (Python 3.12) API for the Sprint 1–2 stories. The web app talks **only** to this
API. Supabase provides the database (PostgreSQL), sign-in (Auth, incl. TOTP 2FA) and file
storage. The browser never talks to Supabase and never sees a Supabase key.

```
Browser ──► FastAPI (/api/v1) ──► Supabase Auth     (publishable key: sign-in, 2FA)
                    │       └───► Supabase Auth admin + Storage (secret key, server only)
                    └───────────► PostgreSQL         (DATABASE_URL, SQLAlchemy + Alembic)
On-premises machine ──► FastAPI /api/v1/machine/*  (machine token)
```

## What is real and what is simulated

| Part | Status |
|---|---|
| Sign-in, lockout, sessions, 2FA, password links, roles, profiles, properties, cameras, zones, AI settings, privacy mode, audit log, settings | **Real** (Supabase Auth + PostgreSQL) |
| Camera credentials | **Real**: Fernet-encrypted, never returned to web or mobile |
| Live-view tokens (5 minutes, one camera, owner check) | **Real** |
| Live **video** | **Test pattern.** The token check is real, but there is no video until MediaMTX is set up. The browser draws a demo picture tagged "Demo video". |
| Camera status, last seen, connection test results | **From the on-premises machine.** It does not exist yet, so `scripts/onprem_simulator.py` reports instead (clearly a simulator). After 2 minutes without a report a camera shows as offline. |
| AI processing | **Not built.** The API always says so: `ai_active` is `false` and the AI status is "not set up" or "stopped", never "running". |
| Emails (set-password, reset) | **Outbox table** by default: saved, not sent. Read with `python -m app.cli outbox`. Set `EMAIL_MODE=smtp` to really send them (see [Email](#email)). |
| Events and their review | **Real** API and database. Until the AI exists, events come from the simulator; those are marked "Simulated" in the web app. |
| Incidents and notifications | **Real** API and database. Notifications are in-app only: no push, no email. |
| Evidence storage (private bucket, signed URLs, retention cleanup) | **Real** |

## How to run

You need: Python 3.12 (`uv` installs it for you), and Docker Desktop for the tests.
If the `uv` command is not found after `pip install uv`, type `python -m uv` instead of `uv`.

```bash
cd backend
pip install uv                 # once
uv sync                        # creates .venv with Python 3.12 and installs everything
cp .env.example .env           # then fill in .env (see "Secrets" below)
uv run alembic upgrade head    # creates or updates the tables in your Supabase database (run again after an update)
uv run python -m app.cli setup-storage      # private "evidence" bucket
uv run python -m app.cli seed-demo          # demo accounts, properties, cameras
uv run uvicorn app.main:app --reload --port 8000
```

API docs (Swagger): **http://localhost:8000/docs**

In a second terminal, start the simulated on-premises machine so cameras show as online
and connection tests get answered:

```bash
cd backend
uv run python scripts/onprem_simulator.py
```

Then run the web app in live mode (see below) and open **http://localhost:3000**.

### Switch the web app between mock and live

In `web/.env.local`:

```bash
NEXT_PUBLIC_API_MODE=live                              # or "mock" (no backend needed)
NEXT_PUBLIC_API_BASE_URL=http://localhost:8000/api/v1
```

Restart `npm run dev` after changing it. Nothing else in the web app changes: the backend
returns exactly the same shapes as the mock.


```bash
uv run python -m app.cli create-admin --email you@example.com --name "Your Name"
```

### Other commands

| Command | What it does |
|---|---|
| `uv run python -m app.cli outbox` | Shows the latest captured emails (set-password and reset links); only for `EMAIL_MODE=outbox` |
| `uv run python -m app.cli create-machine --property <id> --save` | New on-premises machine token for a property |
| `uv run python -m app.cli retention-cleanup` | Deletes evidence files and rows older than the retention setting. Run it daily (Task Scheduler / cron). |
| `uv run python scripts/onprem_simulator.py --force <camera-id>=no_response` | Simulates a camera going offline |
| `uv run python scripts/onprem_simulator.py --upload-snapshot <camera-id>` | Uploads a grey placeholder image to the private bucket |
| `uv run python scripts/onprem_simulator.py --send-events <camera-id>` | Sends one simulated event of every type, each with a placeholder image. Add `--minutes-ago 90` to send them late. |

## Events from the machine

`POST /api/v1/machine/events` saves one detection. The machine makes a unique `event_id` (a UUID) and
sends the same one again when it retries, so an event is never saved twice (`201` = saved now, `200` =
already saved). `occurred_at` is the real time of the detection, also when it is sent late.

What the machine does with the answer:

| Answer | What to do |
|---|---|
| No answer, `503 SERVER_ERROR` or any other 5xx, `429` | **Keep** the event and send it again later |
| `401 UNAUTHORIZED` | **Keep** it; the machine token is wrong |
| `404 NOT_FOUND` | **Keep** it; the server address is wrong |
| `404 CAMERA_NOT_FOUND` | **Drop**: the camera was removed or belongs to another property |
| `409 PRIVACY_MODE`, `409 FEATURE_OFF` | **Drop**: the Homeowner turned this off |
| `422 EVENT_IN_FUTURE` | **Drop**: more than 5 minutes in the future (check the machine's clock) |
| `422 EVENT_TOO_OLD` | **Drop**: older than the retention period |
| `422 ZONE_NOT_FOUND`, `ZONE_MISMATCH`, `EVIDENCE_NOT_FOUND`, `VALIDATION_ERROR` | **Drop**: this event can never be accepted |

Privacy mode, the AI switches and the zones are checked as they are when the event arrives, not as they
were when it happened.

An event stays when its camera, zone or evidence file is deleted. It keeps the names from the time of
the event.

### Alerts

A new event also makes an in-app notification, in the same database transaction. It makes none when

- the Homeowner turned off alerts for this event type or camera (without saved settings all are on), or
- the last alert for this camera and event type is less than the cooldown ago (platform settings,
  5 minutes by default). This counts from when the server received the events, so a backlog after an
  internet failure is one alert per camera and event type. The alert shows when its event really happened.

The event itself is always saved.

## Secrets

`backend/.env` is git-ignored. Never commit it or paste its values anywhere else.

| Variable | Where to find it |
|---|---|
| `SUPABASE_URL` | Supabase Dashboard > Project Settings > Data API > Project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Project Settings > API Keys > Publishable key (`sb_publishable_...`) |
| `SUPABASE_SECRET_KEY` | Project Settings > API Keys > Secret key (`sb_secret_...`) |
| `DATABASE_URL` | Connect (top bar) > **Session pooler** connection string, with your database password filled in |
| `CAMERA_CREDENTIALS_KEY` | Generate (below) |
| `SESSION_ENCRYPTION_KEY` | Generate (below) |
| `SMTP_PASSWORD` | Your email provider; only for `EMAIL_MODE=smtp` (see [Email](#email)) |

Generate each encryption key once (run it twice, one key per variable):

```bash
uv run python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Keep `CAMERA_CREDENTIALS_KEY` safe: if it is lost, the saved camera passwords cannot be
read and must be entered again.

## Email

`EMAIL_MODE` in `backend/.env` decides what happens to set-password and reset emails:

| Mode | What happens |
|---|---|
| `outbox` (default) | Saved in the `outbox_emails` table, not sent |
| `smtp` | Sent through your mail server over STARTTLS. The link is not saved in the outbox or logged. |

For `smtp`, fill in all of these. If one is missing the API does not start, and the error names it:

| Variable | Value |
|---|---|
| `SMTP_HOST` | The provider's server, e.g. `smtp.gmail.com` |
| `SMTP_PORT` | The STARTTLS port, usually `587`. Port `465` works differently and is not supported. |
| `SMTP_USERNAME` | An email address. It is also the sender of the emails. |
| `SMTP_PASSWORD` | The SMTP password (for Gmail an app password, not your normal password) |
| `SMTP_FROM_NAME` | The sender name people see, e.g. `Secure Vision AI` |

Also set `WEB_ORIGIN` to the web app's real address: the links in the emails start with it.
Restart the API after changing these.

If an email cannot be sent:

- **Add Homeowner:** the account is kept and the Administrator sees an error. Open the account and
  use "Resend set-password link".
- **Resend link:** the Administrator sees an error and can try again.
- **Forgot password:** the answer is always the same. The email is prepared after the answer has
  been sent, so neither the answer nor its speed shows whether an account exists. Failures are
  only in the server log (without the link).

"Forgot password" is limited: 1 email per account per minute, 5 per account per hour, and 100 per
day for the whole system. Over a limit nothing is sent, the answer stays the same and the last link
keeps working. The limits count rows in `password_links`, so they survive restarts and work with
several servers. Attempts that fail also count. "Resend set-password link" (Administrator) is not
limited and not counted. The numbers are at the top of `app/mailer.py`.

## Hosting and Docker

The backend and the web app run on Azure Container Apps. Every push to `main` deploys them
automatically (see [Automatic deployment](#automatic-deployment)). The Vercel site is separate.

`backend/Dockerfile` builds the image used on Azure:

- On every start it runs `alembic upgrade head`, then uvicorn on `$PORT` (8000 if not set).
- Health check: `GET /health` (does not touch the database).
- Nothing is saved to the container's disk: data is in Supabase Postgres, snapshots and clips
  in the private Supabase Storage bucket `evidence`, and emails in the outbox table (`EMAIL_MODE=outbox`).
- Settings and secrets come only from environment variables, never from the image.

To build and run the image on your own computer, from the repository root:

```bash
docker build -t secure-vision-api backend
docker run --rm -p 8000:10000 --env-file backend/.env -e PORT=10000 secure-vision-api
```

This uses the real database in `backend/.env`, and applies any new migrations to it.

### Images for Azure

The workflow `.github/workflows/images.yml` runs on every push to `main`, or by hand (GitHub >
Actions > Images > Run workflow, on `main`). A push that changes only `.md` files or `docs/` does
not start it. It runs all tests first, then builds both images for `linux/amd64` and pushes them to
the GitHub Container Registry:

- `ghcr.io/<owner>/securevision-api`
- `ghcr.io/<owner>/securevision-web` (live mode)

`<owner>` is the GitHub account in lowercase. Each image gets two tags: the commit SHA and
`latest`. Azure gets the SHA tag, so you always know which version is running.

The web image needs two repository variables (GitHub > Settings > Secrets and variables >
Actions > **Variables**). They are public addresses, not secrets. Until both are set, the "Web
image" job fails with a message that names the missing one; the API image is still built.

| Variable | Value |
|---|---|
| `AZURE_API_URL` | The API's public address, e.g. `https://securevision-api.<region>.azurecontainerapps.io` (no `/api` at the end) |
| `AZURE_WEB_URL` | The web app's public address |

After changing a variable, run the workflow again: the addresses are fixed in the web image.

Settings for the Container Apps:

| | API | Web |
|---|---|---|
| Target port | `8000` | `3000` |
| Health check | `GET /health` | `GET /login` |
| Environment variables | Everything from `backend/.env`, with secret values stored as Container Apps **secrets**, plus `APP_ENV=production`, `COOKIE_SECURE=true` and `WEB_ORIGIN` = the web app's address | none |

New packages on ghcr.io are private, so Azure needs a GitHub token with `read:packages` to pull them.

### Automatic deployment

After both images are pushed, the "Deploy to Azure" job in the same workflow:

1. Updates `securevision-api` and waits up to 5 minutes for the new version to be ready and for
   `/health` to return 200 three times in a row.
2. Only if that worked, updates `securevision-web` and checks `/login` and `/api/v1/health` the
   same way.

If a test fails, nothing is deployed. If the API check fails, the web app is not changed.

**The job changes only the image.** It never changes settings, secrets, health checks or the number
of replicas. If new code needs a new setting or secret, **add it in Azure by hand before you merge
the code**.

The job runs only on `main` and only when these repository variables are set (same place as the two
above). They are IDs, not secrets; GitHub signs in to Azure without a password (OIDC).

| Variable | Value |
|---|---|
| `AZURE_CLIENT_ID` | Client ID of the Azure identity that GitHub uses |
| `AZURE_TENANT_ID` | Azure tenant ID |
| `AZURE_SUBSCRIPTION_ID` | Azure subscription ID |

To stop automatic deployment, delete `AZURE_CLIENT_ID`.

**If a check fails**, the job log shows the exact `az containerapp update` command that puts the
previous image back. Nothing is restored automatically. Restoring an image does not undo database
migrations: if the new version added a migration, the older API image cannot start, because it does
not know that migration. In that case fix the code and merge again.

## Tests

The tests use a **local PostgreSQL in Docker**, a **fake Supabase** and a **fake mail server**. They
never touch the real project and never send real email.

```bash
docker compose -f docker-compose.test.yml up -d   # once per session
uv run pytest                  # all tests
uv run ruff check .            # lint
uv run mypy app scripts        # typecheck
```

Optional smoke test against the **real** Supabase project (creates and deletes a
throw-away user and file):

```bash
RUN_SUPABASE_SMOKE=1 uv run pytest -m smoke tests/smoke      # PowerShell: $env:RUN_SUPABASE_SMOKE=1
```

## Code layout

| Path | Contents |
|---|---|
| `app/main.py` | App, CORS, error format, routers under `/api/v1` |
| `app/routers/` | `auth` (login, 2FA step, refresh, password links), `me`, `admin`, `properties`, `cameras` (incl. AI settings, live tokens and the test-pattern gateway), `zones`, `events`, `incidents`, `notifications`, `machine` (on-premises machine), `evidence` |
| `app/events.py` | Which events are accepted, and how they are shown |
| `app/incidents.py` | Status, escalation, notes and history of incidents |
| `app/notifications.py` | Which events make an alert: settings and cooldown |
| `app/auth.py` | Sessions, role checks, lockout |
| `app/mailer.py` | Password links and their emails (outbox or SMTP) |
| `app/supabase.py` | The only code that talks to Supabase |
| `app/models.py` + `alembic/` | Tables and migrations (RLS on for every table, no policies) |
| `app/cli.py` | Admin, seed, storage, machine, cleanup and outbox commands |
| `scripts/onprem_simulator.py` | SIMULATED on-premises machine |
| `tests/` | pytest (local Postgres + fake Supabase); `tests/smoke/` is the optional real-project test |
