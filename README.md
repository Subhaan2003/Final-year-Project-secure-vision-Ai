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

| Runs on-premises (in the home) | Runs in the cloud |
|---|---|
| AI pipeline (OpenCV / PyTorch), raw video processing, MediaMTX streaming gateway | Web app (Next.js), backend API (FastAPI), Supabase (PostgreSQL, Auth, Storage) |

The web app talks only to the FastAPI backend. FastAPI uses Supabase for the database,
sign-in (incl. 2FA) and private file storage; the browser never talks to Supabase directly.

Web and mobile clients never receive RTSP URLs or camera credentials. Camera credentials
are stored encrypted on the server. Live view uses 5-minute tokens.

## Repository layout

| Folder | Contents | Status |
|---|---|---|
| [`web/`](web/) | Next.js web app (Administrator + Homeowner) | Sprint 1–2 screens done; Sprint 3–6 clickable preview on demo data |
| `mobile/` | Expo app for Homeowners | planned |
| [`backend/`](backend/) | FastAPI API, Alembic migrations, Supabase Auth/Storage | Sprint 1–2 stories |
| `ai-pipeline/` | On-premises AI processing | planned |
| `docs/` | Architecture and API notes | planned |

## Quick start (web)

Requires Node.js 24.15 or newer.

```bash
cd web
cp .env.example .env.local   # mock mode by default, no backend needed
npm install
npm run dev                  # http://localhost:3000
npm test                     # unit/component tests
```

See [web/README.md](web/README.md) for mock vs live API mode, and
[backend/README.md](backend/README.md) to run the real backend.

## Workflow

- One branch per sprint (e.g. `sprint-2`), created from `main` and merged back at the end
  of the sprint.
- Short, plain-English commit messages, e.g. "Add camera privacy mode".
- Never commit secrets. Use `.env` files locally and keep `.env.example` up to date.
- Project rules for contributors and AI assistants are in [CLAUDE.md](CLAUDE.md).
