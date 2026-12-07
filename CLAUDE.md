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
| Streaming gateway | MediaMTX (WebRTC/HLS) |
| Push notifications | Firebase Cloud Messaging |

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

### Sprint 1 (current)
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

### Sprint 2 (next — do not start until Sprint 1 is done)
- CM-04 to CM-10: camera status, per-camera AI switches, update connection details,
  location labels, duplicate check, privacy mode, last-seen time and error reason
- LM-01 to LM-08: web and mobile live view through MediaMTX, multi-camera grid
  (1x1, 2x2, up to 4 feeds), stream access control, feed-unavailable messages,
  full screen, automatic reconnection

## Team decisions (confirmed by the team)
- **No public sign-up.** Homeowner accounts are created only by an Administrator (UP-02).
- **Build order: frontend first.** `/web` (Next.js App Router, TypeScript, Tailwind) is built
  against a typed API client with a mock mode; one setting switches it to the real FastAPI API.
  Expo mobile comes after web. Backend follows.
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
- **Email:** captured-email fake for now; the real provider will be decided later.
- **Python:** backend pinned to Python 3.12.
- **Properties:** a Homeowner can own more than one property. Fields: name, address, city.
- **Platform settings (UP-06):** every change is written to the audit log.
  | Setting | Default | Range |
  |---|---|---|
  | Retention period | 30 days | 7–90 days |
  | Session idle timeout | 30 minutes | 15–120 minutes |
  | Alert cooldown | 5 minutes | 1–30 minutes |
- **CI:** GitHub Actions runs on every PR.

### Jira keys
| Story | Jira | Story | Jira | Story | Jira |
|---|---|---|---|---|---|
| UP-01 | KAN-30 | UP-06 | KAN-35 | CM-01 | KAN-40 |
| UP-02 | KAN-31 | UP-07 | KAN-36 | CM-02 | KAN-41 |
| UP-03 | KAN-32 | UP-08 | KAN-37 | CM-03 | KAN-42 |
| UP-04 | KAN-33 | UP-09 | KAN-38 | NFR-03 | KAN-43 |
| UP-05 | KAN-34 | UP-10 | KAN-39 | NFR-06 | KAN-44 |

## Working rules
- Real, working, tested code only. No placeholder or "fake" features. Never claim something
  works unless it was actually run.
- Write tests for each story (pytest for the backend). Run them and report results honestly,
  including failures.
- One feature branch and one focused commit set per story. Mention the Jira key in commit
  messages.
- Never commit secrets. Use `.env` files (git-ignored) plus a committed `.env.example`.
- If something is unclear or not listed in this file, **ask** instead of assuming.

## Git workflow
- `main` is protected: no direct pushes; changes land via reviewed pull requests.
- Feature branches are named after Jira keys: `KAN-<n>-<short-slug>` (e.g. `KAN-18-login`).
- Commit messages start with the Jira key, e.g. `KAN-18: add login endpoint`.
- Each PR covers one story, links the Jira issue, and needs at least one teammate review.
