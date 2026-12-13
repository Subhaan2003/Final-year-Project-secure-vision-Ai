# Secure Vision AI

**AI-Powered Residential Security Surveillance and Incident Management System**
Final Year Project, BSSE, University of Management and Technology (UMT).

## Live demo

**[final-year-project-secure-vision-ai.vercel.app](https://final-year-project-secure-vision-ai.vercel.app/)**

The online demo runs on **demo data** inside your browser: there are no real cameras and no
real video (live feeds show a test picture tagged "Demo video"). Nothing you change affects
other visitors.

| Role | Email | Password |
|---|---|---|
| Homeowner | `ayesha@example.com` | `Homeowner@123` |
| Administrator | `admin@securevision.test` | `Admin@12345` |

## Screenshots

| Login | Live monitoring |
|---|---|
| ![Login page with a security camera photo in the background](docs/screenshots/readme/login.png) | ![Live monitoring page with two cameras showing a demo picture](docs/screenshots/readme/live-monitoring.png) |

| Cameras | Dashboard (preview) |
|---|---|
| ![Cameras page listing two cameras that are online](docs/screenshots/readme/cameras.png) | ![Dashboard page with event trend, camera status and incidents](docs/screenshots/readme/dashboard.png) |

All screenshots show demo data.

## Overview

Secure Vision AI helps Homeowners watch over their homes with the IP cameras they already
have. They see their cameras in one place, and AI will flag *potential* security events for
them to review. The AI only suggests; a person always makes the decision.

There are two roles. An **Administrator** creates and manages Homeowner accounts (there is no
public sign-up). A **Homeowner** manages their own properties and cameras.

### Main features

| Feature | What it does | Status |
|---|---|---|
| Secure sign-in | Login with optional two-factor authentication (2FA), account lock after 5 failed attempts, password reset by email link | Done (emails are captured, not sent, until an email provider is chosen) |
| Camera management | Add, edit, test and remove cameras; online status, location labels, privacy mode | Done (camera status and tests are simulated until the on-premises machine exists) |
| Live monitoring | One camera or a grid of up to 4, full screen, automatic reconnection | Screens and access control done; shows a test picture until the streaming gateway is set up |
| Events and incidents | Review potential detections, group them into incidents, dashboard and analytics | Clickable preview on demo data |
| AI detection | The four AI features below | Planned |

### Planned AI features

1. **Person detection and tracking** (YOLO + ByteTrack, temporary track IDs, no identity)
2. **Potential unauthorized entry** (restricted zones and boundary lines drawn by the Homeowner)
3. **Suspicious activity** (face-obscured or masked-person indicator for review, and loitering
   for more than 60 seconds)
4. **Fire and smoke detection**

The project does not do face recognition.

### Team

| Name | Role |
|---|---|
| Talha Subhaan Wahla | Team member |
| Muhammad Talha | Team member |
| Usman Shamoon | Team member |
| Shahbaz Khan | Team member |
| Ms. Shehla Afzal | Supervisor |
| Ms. Amber Sultan | Co-supervisor |

## Architecture

Secure Vision AI uses a **hybrid edge + cloud** design. Heavy and private work (camera video
and AI) stays on a machine inside the home. The cloud only hosts the web app, the API and the
database.

```mermaid
flowchart TB
    user["Homeowner / Administrator<br/>(browser)"]

    subgraph cloud["Cloud"]
        web["Web app<br/>Next.js on Vercel"]
        api["Backend API<br/>FastAPI (Docker)"]
        supa[("Supabase<br/>PostgreSQL, Auth, Storage")]
    end

    subgraph home["On-premises machine (in the home)"]
        ai["AI models and<br/>video processing<br/>(planned)"]
        media["MediaMTX<br/>streaming gateway<br/>(planned)"]
    end

    cams["IP / RTSP cameras"]

    user --> web
    web -->|"/api"| api
    api --> supa
    cams -->|"RTSP, local network only"| ai
    cams -->|"RTSP, local network only"| media
    ai -->|"status and events"| api
    media -.->|"live view with a 5-minute token"| user
```

| Part | Runs on | Job |
|---|---|---|
| Web app | Vercel | Screens for Homeowners and Administrators |
| Backend API | Cloud, as a Docker container (set up for Render) | The only API the web app talks to: sign-in, roles, properties, cameras, live-view tokens |
| Supabase | Cloud | PostgreSQL database, Auth (login and 2FA), private Storage for snapshots and clips |
| AI and video | On-premises machine | Reads the cameras, runs the AI models, reports status and events |

**Current state:** the on-premises machine is not built yet. A
[simulator](backend/scripts/onprem_simulator.py) reports camera status in its place. The
online demo uses only the web app with demo data.

### Security by design

- The browser never receives RTSP addresses or camera passwords. They are stored encrypted on
  the server.
- The browser never talks to Supabase directly; only the backend holds the Supabase keys.
- Live-view tokens last 5 minutes and work for one camera only.

## Tech stack

| Area | Technology |
|---|---|
| Web app | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 |
| Backend | Python 3.12, FastAPI, SQLAlchemy, Alembic migrations |
| Database, sign-in, files | Supabase (PostgreSQL, Auth, Storage) |
| Containers | Docker (backend image and the local test database) |
| Hosting | Vercel (web app), Render configuration for the backend (`render.yaml`) |
| Tests and CI | Vitest, React Testing Library, pytest, GitHub Actions |
| Planned | OpenCV, PyTorch, YOLO and ByteTrack (AI), MediaMTX (streaming), React Native / Expo (mobile), Firebase Cloud Messaging (push notifications) |

## Project structure

```
web/                  Next.js web app (Homeowner and Administrator)
  src/app/            pages (routes)
  src/features/       one folder per area (sign-in, cameras, live view, ...)
  src/components/     shared buttons, cards, layout
  src/mocks/          the demo-data API used in mock mode
backend/              FastAPI backend
  app/                API routes, sign-in, database models, commands
  alembic/            database migrations
  scripts/            simulator for the on-premises machine
  tests/              pytest tests
docs/
  design/             design system (colours, fonts, components)
  figma/              screen designs
  screenshots/        pictures of the app
.github/workflows/    automatic checks on every pull request
render.yaml           hosting settings for the backend
```

More detail: [web/README.md](web/README.md) and [backend/README.md](backend/README.md).

## Run locally

### Option A: web app only (mock mode, easiest)

No backend, database or keys needed. You need [Node.js](https://nodejs.org) 24.15 or newer.

```bash
cd web
npm install
npm run dev
```

Open **http://localhost:3000** and sign in with a demo account from [Live demo](#live-demo).

### Option B: everything (live mode)

You need Node.js 24.15 or newer, Python with `pip`, and your own Supabase project. Use three
terminals, each starting in the repository root.

**1. Backend**

```bash
cd backend
pip install uv                              # once
uv sync                                     # installs Python 3.12 and the packages
cp .env.example .env                        # then fill in .env
uv run alembic upgrade head                 # creates the database tables
uv run python -m app.cli setup-storage      # creates the private file bucket
uv run python -m app.cli seed-demo          # demo accounts, properties and cameras
uv run uvicorn app.main:app --reload --port 8000
```

Where to find each value for `.env`: [backend/README.md, "Secrets"](backend/README.md#secrets).
API documentation (Swagger): **http://localhost:8000/docs**

**2. Simulator** (stands in for the on-premises machine, so cameras show as online)

```bash
cd backend
uv run python scripts/onprem_simulator.py
```

**3. Web app in live mode**

```bash
cd web
npm install
cp .env.example .env.local
```

In `web/.env.local`, set:

```bash
NEXT_PUBLIC_API_MODE=live
NEXT_PUBLIC_API_BASE_URL=http://localhost:8000/api/v1
```

Then run `npm run dev` and open **http://localhost:3000**. The demo accounts are the same. To
go back to demo data, set `NEXT_PUBLIC_API_MODE=mock` and restart `npm run dev`.

### Tests

```bash
cd web
npm test
```

```bash
cd backend                                        # needs Docker Desktop running
docker compose -f docker-compose.test.yml up -d   # local test database
uv run pytest
```

## Workflow

- One branch per sprint (e.g. `sprint-2`), created from `main` and merged back at the end
  of the sprint.
- Short, plain-English commit messages, e.g. "Add camera privacy mode".
- Never commit secrets. Use `.env` files locally and keep `.env.example` up to date.
- Project rules for contributors and AI assistants are in [CLAUDE.md](CLAUDE.md).
