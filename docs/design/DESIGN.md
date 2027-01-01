# Secure Vision AI – Design Guide

This file is the single source of truth for the look of the web app AND the
mobile app (Expo / React Native). Sections 1–9 are shared or web-specific;
section 10 covers mobile.
Claude Code must follow it for every screen. Change values here, then ask
Claude Code to "apply DESIGN.md again".

Scope: this guide changes COLOURS, FONTS, ICONS and THEMES only.
Keep the current page layouts (sidebar, top bar, page structure) as they are.

Style reference: a clean, minimal, neutral look (white/grey surfaces, near-black
text and buttons, thin outline icons), inspired by modern home-security dashboards.
Do not copy any other product's name, logo or exact layout.

---

## 1. Themes

- Two themes: **Light** and **Dark**.
- Default: follow the user's system setting (`prefers-color-scheme`).
- A theme switch in the top bar with three options: **Light / Dark / System**.
  Remember the choice (localStorage). Apply it before first paint (no flash).
- Implementation:
  - Two-layer tokens: primitive colours (e.g. `--gray-900`) and semantic tokens
    (e.g. `--color-text`).
  - Components use ONLY semantic tokens. No hard-coded hex values in components.
  - Theme switching re-maps the semantic tokens with `[data-theme="light"]` and
    `[data-theme="dark"]` on `<html>`.
- Dark mode is NOT an inverted light mode:
  - Surfaces get lighter as they rise (cards are lighter than the page).
  - Do not rely on shadows in dark mode.
  - Check contrast again in dark mode for every colour.

---

## 2. Colours

Rules:
- Neutral and calm. Mostly greys, near-black and white.
- Colour is used only for meaning (status and alerts), not decoration.
- NO purple, violet, indigo, neon blue, pink, rainbow or decorative gradients.

### 2.1 Semantic tokens

| Token | Light | Dark | Used for |
|---|---|---|---|
| `--color-bg` | `#F4F5F7` | `#0B0C0E` | Page background |
| `--color-surface` | `#FFFFFF` | `#141518` | Cards, tables, sidebar |
| `--color-surface-raised` | `#F9FAFB` | `#1C1D21` | Hover rows, menus, inputs |
| `--color-surface-sunken` | `#ECEEF1` | `#08090A` | Video tile background, wells |
| `--color-border` | `#E3E6EA` | `#26282D` | Card borders and dividers (decorative only) |
| `--color-border-input` | `#8A929C` | `#6E747C` | Input, select and checkbox outlines (at least 3:1) |
| `--color-border-strong` | `#CDD2D8` | `#383B42` | Dividers, focused input border |
| `--color-text` | `#111418` | `#EDEEF0` | Main text (no pure white in dark) |
| `--color-text-muted` | `#5E6670` | `#9BA1A9` | Secondary text, labels, timestamps |
| `--color-text-subtle` | `#8A929C` | `#6E747C` | Placeholders only (never real information) |
| `--color-primary` | `#111418` | `#EDEEF0` | Primary buttons, active tab pill |
| `--color-primary-hover` | `#2A2F36` | `#FFFFFF` | Primary hover |
| `--color-on-primary` | `#FFFFFF` | `#0B0C0E` | Text on primary buttons |
| `--color-accent` | `#0F766E` | `#2DD4BF` | Links, focus ring, small highlights only |
| `--color-focus-ring` | `#0F766E` | `#2DD4BF` | Keyboard focus outline (2px) |
| `--color-on-video` | `#FFFFFF` | `#FFFFFF` | Text and icons on top of video (same in both themes) |
| `--color-video-scrim` | `rgba(0,0,0,0.55)` | `rgba(0,0,0,0.55)` | Dark gradient behind text on video |
| `--color-video-bars` | `#08090A` | `#08090A` | Beside a playing picture that is not 16:9 (e.g. an upright phone) |

### 2.2 Status colours (same meaning everywhere)

| Token | Light | Dark | Meaning |
|---|---|---|---|
| `--color-success` | `#15803D` | `#4ADE80` | Online, Live, Saved |
| `--color-warning` | `#B45309` | `#FBBF24` | Privacy mode, Reconnecting, Mock mode |
| `--color-danger` | `#B91C1C` | `#F87171` | Error, Offline alert, Locked, Deactivated |
| `--color-neutral` | `#6B7280` | `#9CA3AF` | Offline, Disabled |

Badges use a soft background (status colour at about 12% opacity) and a small dot
or icon in the status colour.
- Light mode: badge TEXT is `--color-text` (near-black). The status colour is used
  only for the dot or icon and the soft background. (Status-coloured text is below
  4.5:1 on light backgrounds.)
- Dark mode: badge text may use the status colour.
Never use colour alone: always add a word (e.g. "Online", "Offline").

---

## 3. Typography

- Font: **Geist Sans** (via the `geist` package / next/font).
- Numbers, timestamps and IDs: **Geist Mono**, with tabular numbers.
- Sizes:
  - Page title: 24px / semibold
  - Section title: 18px / semibold
  - Card title: 15px / medium
  - Body: 14px / regular
  - Small / labels: 12px / medium
- Line height: 1.5 for body, 1.25 for titles.
- In dark mode, use one weight lighter for large text if it looks too heavy.
- No oversized hero text inside the app.

---

## 4. Icons

- One icon set only: **lucide-react**.
- Outline style, `strokeWidth={1.5}`, size 18px (16px in dense tables, 20px in
  the sidebar).
- Icons take the current text colour; no coloured icons except status icons.
- No emoji, no sparkle icons, no "AI-powered" badges.
- Icon-only buttons must have an `aria-label` and a tooltip.

---

## 5. Shape, spacing and elevation

- Radius: 12px for cards and video tiles, 8px for inputs and buttons,
  999px (pill) for tabs, chips and badges.
- Spacing scale: 4, 8, 12, 16, 24, 32px.
- Light mode: very soft shadow on cards (`0 1px 2px rgba(17,20,24,0.06)`).
- Dark mode: no resting shadows on cards. Separate layers with surface colours and
  borders. Only buttons (`--shadow-button`) and the hover lift (`--shadow-lift`) use a
  soft shadow.
- Glass effect is used only in these places:
  - **Top bar and modals** (`glass`):
    - Light: `rgba(255,255,255,0.72)` + `backdrop-filter: blur(12px)`
    - Dark: `rgba(20,21,24,0.72)` + `backdrop-filter: blur(12px)`
    - Plus a 1px `--color-border`.
  - **All buttons** (`glass-button`, applied once in the shared `Button` component and
    `link-styles.ts`, never page by page):
    - Semi-transparent background + `backdrop-filter: blur(10px)`, a thin light border
      (`--glass-edge`) and a soft shadow (`--shadow-button`).
    - Primary keeps its brand colour as a glass tint (`--color-primary` at 88%), so it
      still reads as the main action. Secondary and danger use `--color-surface` at 65%.
    - Text contrast stays at least 4.5:1 in both themes. Disabled buttons drop the
      shadow and fade; the focus ring is unchanged.
  - **Auth page card** (`auth-card`): see "Auth pages" below.
  - Never on tables, forms or video tiles.
- **Write only `backdrop-filter`** (not `-webkit-backdrop-filter`) in CSS. The build adds the
  prefix itself; writing both made the minifier drop the standard one.
- **Auth pages** (login, 2FA, forgot / reset / set password, account locked) **always use
  the dark glass look, in both light and dark mode**, because the background picture is
  always dark. App pages after sign-in follow the chosen theme as usual.
  - The page wrapper has `auth-dark`, which switches every token to the dark theme
    (and `color-scheme: dark`), so shared components need no changes.
  - Background: `web/public/images/login-background.jpg`, `cover` and centred, under a dark
    gradient overlay (`--login-overlay`). If the file is missing, the plain dark background
    is used. No divider line between the brand panel and the card.
  - Card (`auth-card`): `rgba(10,11,13,0.5)` + `backdrop-filter: blur(24px)`, 1px
    `rgba(255,255,255,0.12)` border, large soft shadow, 12px radius. Title and labels white,
    helper text `--color-text-muted`.
  - Inside the card: inputs are glass (white 7%) with a white 40% outline (3.4:1), white
    text and a 2px `--color-focus-ring` (teal) on focus; Chrome autofill keeps the same
    dark look. Alerts are glass (white 7% or a 8% status tint) with a coloured icon.
    Links ("Show", "Forgot password?") use `--color-accent`. Buttons are glass; pressed
    buttons darken slightly.
  - No theme switch on the auth pages (they are always dark); it is in the app after
    sign-in. The badge above the heading ("AI-powered home security") uses `glass-pill`.
  - All card text meets WCAG AA even over a white picture (checked at 4.8:1 or more).
  - Mobile: only the logo sits above the card; the card fills the width minus 16px each side.
- **Hover lift** (`hover-lift`) on cards, banners (alerts), chips, tags and badges:
  - On hover, move up 2px with a slightly stronger shadow (`--shadow-lift`), 150ms ease.
  - Only on devices that can hover (`@media (hover: hover)`), so there is no lift on touch.
  - Off when the user has reduced motion on (`prefers-reduced-motion: reduce`).
  - Not on video tiles, tables or buttons.
  - A lifted card becomes the containing block for `position: fixed` children, so dialogs
    are rendered into `document.body` (portal).

---

## 6. Components

### Sidebar
- `--color-surface` background with a right border.
- Selected item: `--color-surface-raised` background, `--color-text` text and a
  3px `--color-primary` bar on the left. NOT a solid coloured block.
- Hover: `--color-surface-raised`.

### Buttons
- Primary: `--color-primary` background, `--color-on-primary` text.
- Secondary: `--color-surface` background, `--color-border-input` border.
- Danger: `--color-danger` text and border, filled only in the confirm dialog.
- Every button has a visible focus ring (`--color-focus-ring`, 2px, offset 2px).

### Tabs and filters
- Pill-shaped tabs. The active tab uses `--color-primary` with
  `--color-on-primary` text. Inactive tabs show muted text.

### Video tiles (live monitoring)
- `--color-surface-sunken` background, 12px radius.
- Overlay at the top-left: status badge (Live / Offline / Reconnecting / Privacy).
- Overlay at the bottom: camera name, location label and time (Geist Mono) in
  `--color-on-video`, on a `--color-video-scrim` gradient that fades from the bottom
  of the tile. Video tiles stay dark in BOTH themes.
- Full-screen button: icon-only, bottom-right.
- The "Mock feed" label stays visible in mock mode.

### Forms
- Labels above inputs. Inputs use `--color-surface-raised` with a `--color-border-input`
  outline, which turns into `--color-focus-ring` on focus.
- Errors in `--color-danger`, below the field, with an icon.

### No developer text on screens
- No mock-mode banner and no links to developer tools on normal pages.
- Live video always shows the whole picture in its own shape; the tile stays 16:9.
- Demo video (mock mode only): one small "Demo video" pill at the top-right of the
  tile, `--color-on-video` text on `--color-video-scrim`. No text drawn over the video.

---

## 7. Layout improvements (keep the existing structure, add these)

1. **Group cameras by location label on Live monitoring.** Add location tabs
   (All, Gate, Lawn, Garage…) next to the existing status tabs. This uses CM-07
   location labels.
2. **Empty states:** every list (cameras, properties, Homeowners) gets a short
   message and one clear action button (e.g. "Add your first camera").
3. **Loading states:** skeleton placeholders instead of spinners for lists and
   video tiles.
4. **Hover actions on video tiles:** full screen and open camera details appear
   on hover or keyboard focus.
5. **Timestamps:** relative time ("2 min ago") with the exact time in a tooltip.
6. **Responsive:**
   - At 768px the sidebar collapses to icons.
   - The 2x2 grid becomes 1 column below 640px.
7. **Reduced motion:** respect `prefers-reduced-motion` (no pulsing or animated
   transitions).

Not now (later sprints, do NOT build yet): an events "Feed" side panel, an alerts
filmstrip and a dashboard. These belong to the Events, Notifications and Dashboard
stories.

---

## 8. Accessibility checklist (both themes)

- Text contrast at least 4.5:1 (3:1 for large text and icons). Check every
  token pair in BOTH themes.
- Visible keyboard focus on every interactive element.
- All inputs have labels; all icon buttons have `aria-label`.
- Status never shown by colour alone.
- Input outlines and icons at least 3:1 against their background.
- Real information (times, labels) never uses `--color-text-subtle`.
- Respect `prefers-reduced-motion`.

---

## 9. Definition of done for any design change

- [ ] Uses only semantic tokens from this file.
- [ ] Checked in Light AND Dark at 1280px and 768px.
- [ ] Contrast checked in both themes.
- [ ] Screenshots updated in `docs/screenshots/web/light/` and
      `docs/screenshots/web/dark/`.
- [ ] Tests, typecheck, lint and build pass.

---

## 10. Mobile app (Expo / React Native)

The mobile app must look like the same product as the web app: same colours,
fonts, icons, status badges and wording. Only the layout follows mobile patterns.

### 10.1 One shared token source (important)
- React Native cannot use CSS variables. So keep all tokens in ONE TypeScript file
  shared by web and mobile: `packages/design-tokens/tokens.ts`.
  - It exports `light` and `dark` objects with the semantic tokens from section 2,
    plus the font sizes, spacing and radius values.
  - The web generates its CSS variables from this file.
  - Mobile reads it directly through a `useTheme()` hook.
- Never type hex colours inside mobile screens; always use `theme.color...`.

### 10.2 Themes
- Light, Dark and System, the same as web. Default: System (`useColorScheme()`).
- Remember the choice (AsyncStorage).
- Status bar style follows the theme (dark icons in light mode, light icons in dark mode).

### 10.3 Fonts and icons
- Geist Sans and Geist Mono, loaded with `expo-font`.
- Icons: `lucide-react-native`, strokeWidth 1.5, size 22px (24px in the tab bar).
- Mobile type scale:
  - Screen title: 22px / semibold
  - Section title: 17px / semibold
  - Body: 15px
  - Small: 13px
  - Never smaller than 12px.
- Support the system font-size setting (Dynamic Type). Layouts must not break at
  larger text sizes.

### 10.4 Navigation and layout
- Bottom tab bar with 4–5 tabs, e.g. Home, Cameras, Alerts, Profile.
  Icons plus short labels.
- A stack header on detail screens with a back button. Titles stay short.
- Respect safe areas (notch, home indicator) with `react-native-safe-area-context`.
- Screen side padding: 16px. Space between cards: 12px.
- Lists use `FlatList` with pull-to-refresh.
- One primary action per screen, placed at the bottom within thumb reach.

### 10.5 Touch and feedback
- Minimum touch target: 44x44 points.
- Pressed state on every tappable item (slight opacity or background change).
- Light haptic feedback on important actions (e.g. privacy mode toggle, confirm),
  using `expo-haptics`.
- Destructive actions (remove camera, deactivate) use a native confirmation sheet.

### 10.6 Mobile components
- **Camera card:**
  - full-width video tile with a 16:9 ratio and 12px radius;
  - the same status badges as web;
  - camera name, location label and time (Geist Mono) under the video.
- **Live view:**
  - tap a camera to open it full screen;
  - rotating the phone shows landscape full screen.
- **Forms:**
  - large inputs (48px high) with labels above;
  - the correct keyboard type (email, number);
  - "Next" moves to the next field.
- **Loading:** skeleton placeholders, the same as web.
- **Empty states:** a short message plus one action button, the same as web.
- **Bottom sheets** for filters and quick actions, instead of small pop-up menus.

### 10.7 Mobile accessibility and quality
- Contrast rules from section 8 apply to both themes.
- Every icon button has an `accessibilityLabel`.
- Test on a small phone (375pt wide) and a large phone (430pt wide), in both themes.
- Respect "Reduce motion".

### 10.8 Mobile screens (from Figma PID11–PID17)
- Use `docs/figma/mobile/` for layout:
  Login, Homeowner Dashboard, Camera list and live feed, Notifications,
  Event details, Incident history, Profile and settings.
- Build only the screens whose stories are in the current sprint.