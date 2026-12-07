# Secure Vision AI

**AI-Powered Residential Security Surveillance and Incident Management System**
Final Year Project, BSSE, University of Management and Technology (UMT).

Team: Talha Subhaan Wahla, Muhammad Talha, Usman Shamoon, Shahbaz Khan
Supervisor: Ms. Shehla Afzal

Secure Vision AI helps Homeowners monitor their home cameras. AI runs on a machine inside
the home and raises alerts for:

1. Person detection and tracking (YOLO + ByteTrack, temporary track IDs, no identity)
2. Potential unauthorized entry (restricted zones and boundary lines drawn by the Homeowner)
3. Suspicious activity (face-obscured/masked-person indicator for review; loitering over 60 s)
4. Fire and smoke detection

## Architecture

| Runs on-premises (in the home) | Runs in the cloud |
|---|---|
| AI pipeline (OpenCV / PyTorch), raw video processing, MediaMTX streaming gateway | Web app (Next.js), backend API (FastAPI), PostgreSQL |

Web and mobile clients never receive RTSP URLs or camera credentials. Camera credentials
are stored encrypted on the server. Live view uses 5-minute tokens.

Roles: **Administrator** and **Homeowner**. There is no public sign-up; Administrators
create Homeowner accounts.

## Repository layout

| Folder | Contents | Status |
|---|---|---|
| [`web/`](web/) | Next.js web app (Administrator + Homeowner) | in progress |
| `mobile/` | Expo app for Homeowners | planned |
| `backend/` | FastAPI API + PostgreSQL migrations | planned |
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

See [web/README.md](web/README.md) for mock vs live API mode.

## Workflow

- `main` is protected: changes land only through pull requests with at least one
  teammate review and green CI.
- One branch per Jira story, named `KAN-<n>-<slug>` (e.g. `KAN-30-login`).
- Commit messages start with the Jira key: `KAN-30: add login form`.
- Never commit secrets. Use `.env` files locally and keep `.env.example` up to date.
- Project rules for contributors and AI assistants are in [CLAUDE.md](CLAUDE.md).
