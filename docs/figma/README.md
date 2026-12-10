# Figma designs

Exported screens from the team's Figma file. The files are named by screen, not by PID, so
the PID column below maps them by name. Please correct any row that is wrong.

The web app follows these designs for **layout and structure**. Colours, fonts, icons and
themes come from [`docs/design/DESIGN.md`](../design/DESIGN.md), which is the single source of
truth for design.

## Web (`web/`)

| PID | File | Screen | Sprint | Status in the web app |
|---|---|---|---|---|
| PID01 | `login.jpeg` | Login | 1 | Used for login, 2FA code, forgot password, reset/set password, account locked |
| PID02 | `Dashboard.jpeg` | Dashboard | 6 | Clickable prototype (`ui-prototype` branch) |
| PID03 | `live monitoring.jpeg` | Live monitoring | 2 | Used for single live view, 1x1 / 2x2 grid, full screen |
| PID04 | `camera management 1.jpeg` | Cameras (list) | 1 + 2 | Used for the cameras list |
| PID04 | `camera management.jpeg` | Camera setup (add / edit) | 1 + 2 | Used for add, edit, test, remove, status, location label, privacy mode, last seen |
| PID05 | `zone configuration.jpeg` | Zone configuration | 3 | Clickable prototype (`ui-prototype` branch) |
| PID06 | `Ai setting.jpeg` | AI configuration | 2 + 3–4 | Per-camera AI switches (CM-05); sensitivity, pipeline status, face-obscured switch as a prototype |
| PID07 | `event.jpeg` | Events | 5 | Clickable prototype (`ui-prototype` branch) |
| PID08 | `incident.jpeg` | Incident | 5 | Clickable prototype (`ui-prototype` branch) |
| PID08 | `incident history.jpeg` | Incident history | 5 | Mobile-style layout; the web prototype uses `incident.jpeg` |
| PID09 | `analytics.jpeg` | Analytics | 6 | Clickable prototype (`ui-prototype` branch) |
| PID10 | `admin.jpeg` | Admin user management | 1 | Used for Homeowners list/detail, platform settings, audit log |

Screens with no web design (profile, password, two-factor settings, properties) are styled to
match PID10.

## Mobile (`mobile/`)

Phone designs for the later Expo app (PID11–PID17). Not used by the web app.

| PID | File | Screen | Status |
|---|---|---|---|
| PID11–PID17 (exact PID not named) | `camera list.jpeg` | Cameras: list with status and location | Expo app, later |

Only this one phone design is in the folder so far. DESIGN.md section 10.8 lists the mobile
screens still to come: Login, Homeowner Dashboard, Camera list and live feed, Notifications,
Event details, Incident history, Profile and settings.

## Out of scope in the designs

Some design details are not part of the agreed scope and are intentionally not built:

- PID06 "Detection sensitivity" panel (confidence slider, loitering seconds, camera scope) and
  the separate "Loitering" switch. Loitering is part of *suspicious activity* (fixed at 60 s,
  5 s occlusion tolerance).
- PID01 "Remember me" checkbox and the example photo with a detection box.
- PID03 "Take snapshot" and the detection overlay on the feed.
- PID04 "Protocol" / "IP / ONVIF" options (the app supports RTSP/RTSPS addresses).
- PID10 "Viewer" role and "Invite user" for other roles (the app has exactly two roles:
  Administrator and Homeowner).
- Notifications bell and help icon in the top bar.
- Prototype pages leave out design details that are not in a backlog story: PID02 "System
  availability" and live tiles, PID05 "Event priority", PID06 confidence slider, loitering
  seconds and camera scope, PID08 "Assignee" (one Homeowner per home), PID09 hourly activity
  and priority distribution.
