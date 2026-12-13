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
| Sign-in, lockout, sessions, 2FA, password links, roles, profiles, properties, cameras, privacy mode, audit log, settings | **Real** (Supabase Auth + PostgreSQL) |
| Camera credentials | **Real**: Fernet-encrypted, never returned to web or mobile |
| Live-view tokens (5 minutes, one camera, owner check) | **Real** |
| Live **video** | **Test pattern.** The token check is real, but there is no video until MediaMTX is set up. The browser draws a demo picture tagged "Demo video". |
| Camera status, last seen, connection test results | **From the on-premises machine.** It does not exist yet, so `scripts/onprem_simulator.py` reports instead (clearly a simulator). |
| Emails (set-password, reset) | **Outbox table** (team decision: no email provider yet). Read with `python -m app.cli outbox`. |
| Evidence storage (private bucket, signed URLs, retention cleanup) | **Real**. Events themselves are Sprint 5. |

## How to run

You need: Python 3.12 (`uv` installs it for you), and Docker Desktop for the tests.
If the `uv` command is not found after `pip install uv`, type `python -m uv` instead of `uv`.

```bash
cd backend
pip install uv                 # once
uv sync                        # creates .venv with Python 3.12 and installs everything
cp .env.example .env           # then fill in .env (see "Secrets" below)
uv run alembic upgrade head    # creates the tables in your Supabase database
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

### Demo accounts (after `seed-demo`)

| Role | Email | Password |
|---|---|---|
| Administrator | `admin@securevision.test` | `Admin@12345` |
| Homeowner | `ayesha@example.com` | `Homeowner@123` (2 cameras) |
| Homeowner with 2FA | `bilal@example.com` | `Homeowner@123` + the key printed by `seed-demo` |
| Deactivated Homeowner | `sara@example.com` | `Homeowner@123` (cannot sign in) |

These are demo accounts with demo passwords. For a real deployment, create the first
Administrator yourself and do not run `seed-demo`:

```bash
uv run python -m app.cli create-admin --email you@example.com --name "Your Name"
```

### Other commands

| Command | What it does |
|---|---|
| `uv run python -m app.cli outbox` | Shows the latest captured emails (set-password and reset links) |
| `uv run python -m app.cli create-machine --property <id> --save` | New on-premises machine token for a property |
| `uv run python -m app.cli retention-cleanup` | Deletes evidence files and rows older than the retention setting. Run it daily (Task Scheduler / cron). |
| `uv run python scripts/onprem_simulator.py --force <camera-id>=no_response` | Simulates a camera going offline |
| `uv run python scripts/onprem_simulator.py --upload-snapshot <camera-id>` | Uploads a grey placeholder image to the private bucket |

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

Generate each encryption key once (run it twice, one key per variable):

```bash
uv run python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Keep `CAMERA_CREDENTIALS_KEY` safe: if it is lost, the saved camera passwords cannot be
read and must be entered again.

## Hosting and Docker

The backend will be hosted on Azure later; for now it runs locally. The web app is deployed
on Vercel.

`backend/Dockerfile` builds the image we will use for Azure:

- On every start it runs `alembic upgrade head`, then uvicorn on `$PORT` (8000 if not set).
- Health check: `GET /health` (does not touch the database).
- Nothing is saved to the container's disk: data is in Supabase Postgres, snapshots and clips
  in the private Supabase Storage bucket `evidence`, and emails in the outbox table.
- Settings and secrets come only from environment variables, never from the image.

To build and run the image on your own computer, from the repository root:

```bash
docker build -t secure-vision-api backend
docker run --rm -p 8000:10000 --env-file backend/.env -e PORT=10000 secure-vision-api
```

## Tests

The tests use a **local PostgreSQL in Docker** and a **fake Supabase**. They never touch the
real project.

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
| `app/routers/` | `auth` (login, 2FA step, refresh, password links), `me`, `admin`, `properties`, `cameras` (incl. live tokens and the test-pattern gateway), `machine` (on-premises machine), `evidence` |
| `app/auth.py` | Sessions, role checks, lockout |
| `app/supabase.py` | The only code that talks to Supabase |
| `app/models.py` + `alembic/` | Tables and migrations (RLS on for every table, no policies) |
| `app/cli.py` | Admin, seed, storage, machine, cleanup and outbox commands |
| `scripts/onprem_simulator.py` | SIMULATED on-premises machine |
| `tests/` | pytest (local Postgres + fake Supabase); `tests/smoke/` is the optional real-project test |
