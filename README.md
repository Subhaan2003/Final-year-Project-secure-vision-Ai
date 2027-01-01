# Secure Vision AI

**AI-Powered Residential Security Surveillance and Incident Management System**
Final Year Project, BSSE, University of Management and Technology (UMT).

## Live demo

**[final-year-project-secure-vision-ai.vercel.app](https://final-year-project-secure-vision-ai.vercel.app/)**

The online demo runs on **demo data** inside your browser: there are no real cameras and no
real video (live feeds show a test picture tagged "Demo video"). Nothing you change affects
other visitors.


## Screenshots

| Login | Live monitoring |
|---|---|
| ![Login page with a security camera photo in the background](docs/screenshots/readme/login.png) | ![Live monitoring page with two cameras showing a demo picture](docs/screenshots/readme/live-monitoring.png) |

| Cameras | Dashboard |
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
| Secure sign-in | Login with optional two-factor authentication (2FA), account lock after 5 failed attempts, password reset by email link | Done (emails are captured by default; SMTP sending can be turned on) |
| Camera management | Add, edit, test and remove cameras; online status, location labels, privacy mode | Done: status and tests come from the on-premises service, which reads real RTSP cameras (H.264) |
| Live monitoring | One camera or a grid of up to 4, full screen, automatic reconnection | Done on the web: real video from the on-premises service. Not in the mobile app yet |
| Zones and AI settings | Draw zones and boundary lines per camera; sensitivity, AI switches and the face-obscured indicator | Done: saved on the server and sent to the on-premises machine. Zones are drawn on an empty area until camera pictures exist, and nothing is detected until the AI is built |
| Events, incidents and alerts | Review potential detections with their snapshots, follow them up as incidents, in-app notifications with a cooldown | Done. Until the AI is built, only simulated test events arrive |
| Dashboard and reports | Dashboard, analytics with a CSV report, evidence retention, system health for the Administrator | Done, calculated from saved data. Old snapshots and clips are deleted once a day. Simulated events are counted and labelled |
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
        web["Web app<br/>Next.js (Docker)"]
        api["Backend API<br/>FastAPI (Docker)"]
        supa[("Supabase<br/>PostgreSQL, Auth, Storage")]
    end

    subgraph home["On-premises machine (in the home)"]
        ai["AI models and<br/>video processing<br/>(planned)"]
        service["On-premises service<br/>reads the cameras"]
        media["MediaMTX<br/>streaming gateway,<br/>behind a gate that<br/>checks every request"]
    end

    cams["IP / RTSP cameras"]

    user --> web
    web -->|"/api"| api
    api --> supa
    cams -->|"RTSP, local network only"| service
    service -.->|"pictures"| ai
    service -->|"camera status, test results"| api
    cams -->|"RTSP, local network only"| media
    ai -.->|"events"| api
    media -->|"live view (HTTPS through<br/>Tailscale Funnel) with a<br/>5-minute token"| user
```

| Part | Runs on | Job |
|---|---|---|
| Web app | Azure Container Apps | Screens for Homeowners and Administrators |
| Backend API | Azure Container Apps | The only API the web app talks to: sign-in, roles, properties, cameras, live-view tokens, events, incidents, reports |
| Supabase | Cloud | PostgreSQL database, Auth (login and 2FA), private Storage for snapshots and clips |
| On-premises service | Laptop in the home | Reads the cameras, reports their status and sends live video to the browser ([/onprem](onprem/README.md)). AI comes later. |

**Hosting:** The web app and the backend run on Azure Container Apps. Every push to `main` runs
the tests and then deploys both (see
[Automatic deployment](backend/README.md#automatic-deployment)). The online demo on Vercel is
separate: it is only the web app with demo data.

**Current state:** the [on-premises service](onprem/README.md) connects to real cameras and sends live video. There is no AI yet, so
a [simulator](backend/scripts/onprem_simulator.py) sends test events. They are marked "Simulated" everywhere in
the web app.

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
| On-premises service | Python 3.12, PyAV (FFmpeg), MediaMTX and Tailscale Funnel (live video), on Windows |
| Database, sign-in, files | Supabase (PostgreSQL, Auth, Storage) |
| Containers | Docker (backend and web images, and the local test database) |
| Hosting | Azure Container Apps (web app and backend); Vercel (online demo) |
| Tests and CI | Vitest, React Testing Library, pytest, GitHub Actions |
| Planned | OpenCV, PyTorch, YOLO and ByteTrack (AI), React Native / Expo (mobile), Firebase Cloud Messaging (push notifications) |



## Workflow

- One branch per sprint or phase (e.g. `sprint-2`, `phase-2-events`), created from `main` and
  merged back at the end.
- Short, plain-English commit messages, e.g. "Add camera privacy mode".
- Never commit secrets. Use `.env` files locally and keep `.env.example` up to date.
- Project rules for contributors and AI assistants are in [CLAUDE.md](CLAUDE.md).
