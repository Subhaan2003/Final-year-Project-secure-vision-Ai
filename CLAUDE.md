# CLAUDE.md — Secure Vision AI

**Secure Vision AI: AI-Powered Residential Security Surveillance and Incident Management System**
University of Management and Technology (UMT), BSSE, product-based Final Year Project.

- Team: Talha Subhaan Wahla, Muhammad Talha, Usman Shamoon, Shahbaz Khan
- Supervisor: Ms. Shehla Afzal
- Repo: `Subhaan2003/Final-year-Project-secure-vision-Ai`
- Sprint tracking: Jira project `KAN`

## Fixed project facts (do NOT change or add to these)

### Domain and roles
- Residential homes only.
- Exactly two app roles: **Administrator** and **Homeowner**. Always spell it "Homeowner"
  (never "home owner", "HomeOwner", "owner", "user role", etc.).

### Exactly four AI features
1. **Person detection and tracking** — YOLO-based detector + ByteTrack, per camera,
   temporary track IDs only, no identity.
2. **Potential unauthorized entry** — Homeowner-drawn restricted zones and boundary lines.
3. **Suspicious activity** —
   - face-obscured/masked-person indicator (for review only), and
   - loitering: a tracked person stays more than **60 seconds** in a configured zone;
     occlusion tolerance **5 seconds**.
4. **Fire and smoke detection** — independent; does not need person tracking.

### Deployment split
- AI and raw video processing run **locally** on an on-premises machine.
- The cloud hosts **only** the web app, backend and database.

### Stack
| Layer | Technology |
|---|---|
| Web | React / Next.js |
| Mobile | React Native / Expo |
| Backend | Python FastAPI |
| Database | PostgreSQL |
| AI | OpenCV / PyTorch |
| Streaming gateway | MediaMTX (HLS), public address through Tailscale Funnel |
| Push notifications | Firebase Cloud Messaging |

### Backend architecture (branch `backend`, confirmed by the team)
- **Supabase** provides PostgreSQL (database), Auth (login, password reset, TOTP 2FA) and
  Storage (event snapshots and short clips, private bucket `evidence`).
- The web app and the API run on **Azure Container Apps**; every push to `main` deploys both, and the
  API runs its migrations when it starts. New settings and secrets must be added in Azure by hand
  **before** merging.
- **FastAPI (Python 3.12) in `/backend` is the only API the web app talks to.** It keeps the
  same API contract as the mock, so switching `NEXT_PUBLIC_API_MODE` from `mock` to `live`
  is the only change in the web app.
- FastAPI uses the Supabase **secret key (server side only)** for Auth admin actions and
  Storage, and **SQLAlchemy + Alembic** migrations for the database (`DATABASE_URL`).
  Never use the Supabase Data API (it is off).
- The browser never talks to Supabase directly and never sees the secret key.
- RLS is on for all public tables, with no public policies.
- Supabase public sign-up is off; email auth and TOTP MFA are on.

### On-premises service (`/onprem`, branch `phase-3-live`)
- Python 3.12 on a Windows laptop (`setup.cmd`, `start.cmd`, `stop.cmd`, `status.cmd`). It uses only the
  backend's machine API, with the machine token of one property. Cameras, zones and settings come from the
  backend, never from a local list.
- PyAV reads RTSP over TCP, H.264 only, never the sound. No camera-specific code, address, size or frame rate.
- Camera addresses and passwords stay in memory. Errors of the video library contain the password: never log
  their text. Only the machine token is saved, encrypted by Windows (DPAPI).
- In privacy mode the camera is not contacted at all, also not for a connection test.
- It must also work with an older API: a new field is left out when the backend refuses it.
- **Live video:** browser → Tailscale Funnel → our gate (`gate.py`) → MediaMTX → camera. The gate checks the token
  in the Authorization header of every request and logs nothing about requests; only it is public. MediaMTX and
  Tailscale run as child programs that end with the service, also after a crash. The machine reports its address
  (`viewing_url`); the newest report of a property counts. Limits: 4 cameras, 3 browsers. A camera is opened only
  while somebody watches, and again when its picture changes its shape (MediaMTX keeps the old size otherwise).
- Without Tailscale, MediaMTX or a new API everything else must keep working and say what is missing.
- The AI plugs in only through `detection.py`. Only one copy runs per computer, and never together with the
  simulator for the same property. The service runs only for testing or presenting (it keeps the API awake).

### Security rules
- Web and mobile clients must **NEVER** receive RTSP URLs or camera credentials
  (not in API responses, logs sent to clients, error messages, or URLs).
- Camera credentials are stored **encrypted** on the server side.
- Live-view tokens are short-lived: **5 minutes**.

### Fixed numeric rules
- Alert cooldown: **5 minutes**.
- Password reset links expire after **15 minutes**.
- Accounts lock for **15 minutes** after **5** failed logins.

### Out of scope (never implement)
Face recognition, cross-camera identity, theft detection, fight detection, PPE detection,
accident prediction, offices or factories.

## Sprint scope

### Sprint 1 (done, merged into main)
- UP-01 secure login and logout with session expiry
- UP-02 Administrator manages Homeowner accounts (create/view/update/deactivate, audit log)
- UP-03 role-based access
- UP-04 property registration and editing
- UP-05 profile update and change password
- UP-06 platform settings (with audit log)
- UP-07 forgot password via email link
- UP-08 account lock after failed logins
- UP-09 reactivate an account
- UP-10 two-factor authentication
- CM-01 add camera (secure credential storage)
- CM-02 edit or remove a camera
- CM-03 test a camera connection
- NFR-03 security baseline (HTTPS, input validation, secrets kept server-side)
- NFR-06 modular code, API documentation (Swagger) and pull-request reviews

### Sprint 2 (done, merged into main)
- CM-04 to CM-10: camera status, per-camera AI switches, update connection details,
  location labels, duplicate check, privacy mode, last-seen time and error reason
- LM-01 to LM-08: web and mobile live view through MediaMTX, multi-camera grid
  (1x1, 2x2, up to 4 feeds), stream access control, feed-unavailable messages,
  full screen, automatic reconnection. Web only so far; the mobile app shows no video yet

### Later work, built in phases
- **Phase 1 (done, merged into main):** zones, AI settings and camera status saved by the backend.
- **Phase 2 (done, merged into main):** events and evidence review, incidents, in-app notifications,
  dashboard, analytics with CSV, evidence retention with a daily cleanup, system health.
- **Phase 3 (branch `phase-3-live`):** part 1, the on-premises service (merged into main); part 2, live video
  through MediaMTX and real pictures in the zone editor (built, not merged yet).
- **Not built yet:** AI detection (the simulator sends test events), video in the mobile app, push notifications.

## Team decisions (confirmed by the team)
- **No public sign-up.** Homeowner accounts are created only by an Administrator (UP-02).
- **Build order: frontend first.** `/web` (Next.js App Router, TypeScript, Tailwind) is built
  against a typed API client with a mock mode; one setting switches it to the real FastAPI API.
  Expo mobile comes after web. The backend is built and used in live mode.
- **CM-03 camera test:** the on-premises machine tests the camera and reports the result to
  the backend over an authenticated channel.
- **2FA:** TOTP with an authenticator app, optional per user (UP-10). Administrators and
  Homeowners can both turn it on.
- **Profile (UP-05):** users edit full name and phone, and change their password (current
  password required). Users cannot change their own email; only an Administrator can.
- **New Homeowner (UP-02):** fields are full name, email (unique) and phone. The system emails
  a set-password link that reuses the UP-07 mechanism (single-use, expires after 15 minutes).
  No temporary passwords.
- **Camera credentials (CM-01/CM-02):** the Add Camera form sends the RTSP URL, username and
  password to the backend once. The UI never receives, shows or pre-fills them. Editing offers
  "Replace credentials" with empty fields.
- **Camera fields (CM-01):** name, property, RTSP URL, username, password. One camera belongs to
  one property.
- **Sessions:** 15-minute access token, 7-day refresh token, 30-minute idle timeout on web.
- **Email:** `EMAIL_MODE=outbox` (default) captures emails in the database; `EMAIL_MODE=smtp`
  sends them over STARTTLS with the `SMTP_*` values in `backend/.env`. In smtp mode the link is
  never stored in the outbox or logged. Tests never send real email. The provider will be decided
  later.
- **Python:** backend pinned to Python 3.12.
- **Properties:** a Homeowner can own more than one property. Fields: name, address, city.
- **Platform settings (UP-06):** every change is written to the audit log.
  | Setting | Default | Range |
  |---|---|---|
  | Retention period (snapshots and clips) | 30 days | 7–90 days |
  | Session idle timeout | 30 minutes | 15–120 minutes |
  | Alert cooldown | 5 minutes | 1–30 minutes |
- **Events:** an event, its incident, notes and history stay when its camera is deleted or its evidence
  is too old. Simulated events count, always labelled ("includes N simulated").
- **Days in reports** follow the browser's time zone, never UTC.
- **Evidence retention:** a daily GitHub Actions workflow calls the API with `MAINTENANCE_TOKEN` (a
  secret in Azure and in GitHub). It deletes the file from Storage first, then its row, also for open
  incidents. If Storage fails, the row stays for the next day. Without the token the cleanup is off.
- **System health** (Administrators only) shows only measured values, and says "not reported" otherwise.
- **`seed-demo`** works only with a database on localhost and never changes an existing account.
- **CI:** GitHub Actions runs on every PR.
- **Password policy:** 8–128 characters, at least one letter and one number.
- **Lockout:** wrong 2FA codes count toward the same 5-attempt lockout as wrong passwords.
- **AI features (CM-05):** new cameras start with all four on; unauthorized entry and
  suspicious activity need person tracking on (fire and smoke is independent).
- **Duplicate cameras (CM-08):** checked within one property (homes reuse private IPs).
- **2FA recovery:** an Administrator can reset (turn off) a user's 2FA from the Homeowner detail
  page, with confirmation, written to the audit log. No backup codes.
- **Properties:** no delete (UP-04 is registration and editing only).
- **Idle timeout setting:** a change applies to signed-in users on their next page load.
- **Order of work:** do not start the AI without asking. The mobile app has its own branches: do not change it
  here, and keep the API compatible with it (new information goes into new fields, never new values of
  existing ones).

### Design
- **Always follow `docs/design/DESIGN.md` for colours, fonts, icons and themes. Keep the
  existing page layouts.**
- Figma (`docs/figma/`): follow the layout and structure of PID01 to PID10.
- PID02, PID05, PID06 (extended), PID07, PID08 and PID09 began as a clickable prototype and now work
  with the backend. In live mode no page may show demo data or the demo picture; mock mode must keep working. Build only backlog stories.

### Jira keys
| Story | Jira | Story | Jira | Story | Jira |
|---|---|---|---|---|---|
| UP-01 | KAN-30 | UP-06 | KAN-35 | CM-01 | KAN-40 |
| UP-02 | KAN-31 | UP-07 | KAN-36 | CM-02 | KAN-41 |
| UP-03 | KAN-32 | UP-08 | KAN-37 | CM-03 | KAN-42 |
| UP-04 | KAN-33 | UP-09 | KAN-38 | NFR-03 | KAN-43 |
| UP-05 | KAN-34 | UP-10 | KAN-39 | NFR-06 | KAN-44 |

Sprint 2: CM-04=KAN-45, CM-05=KAN-46, CM-06=KAN-47, CM-07=KAN-48, CM-08=KAN-49, CM-09=KAN-50,
CM-10=KAN-51, LM-01=KAN-52, LM-02=KAN-53, LM-03=KAN-54 (mobile), LM-04=KAN-55, LM-05=KAN-56,
LM-06=KAN-57, LM-07=KAN-58, LM-08=KAN-59.

## Working rules
- **Only write, run and test code.** Do not create or update Jira items, Word documents,
  meeting minutes or sprint reports — those are handled outside VS Code.
- Real, working, tested code only. No placeholder or "fake" features. Never claim something
  works unless it was actually run.
- Write tests for new behaviour (pytest for the backend). Run them and report results
  honestly, including failures.
- Never commit secrets. Use `.env` files (git-ignored) plus a committed `.env.example`.
- If something is unclear or not listed in this file, **ask** instead of assuming.
- **After each task, explain in short, beginner-friendly words:** what changed, which files,
  and how to see it running (commands + URL).

## Git workflow
- **One branch per sprint or phase** (e.g. `sprint-2`, `phase-2-events`), created from `main`. No
  per-story branches.
- Commit messages are short, plain English, e.g. "Add camera privacy mode". Jira keys are
  not required.
- At the end of a sprint or phase its branch is merged into `main`.
