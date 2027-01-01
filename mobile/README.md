# Secure Vision AI — Mobile app

Expo (React Native, TypeScript) app for Homeowners. It talks only to the FastAPI backend,
through the same API contract as the web app. Design rules: `docs/design/DESIGN.md`, section 10.

## How to run

You need Node.js 24 and the **Expo Go** app on your phone. The phone and the computer must be
on the same Wi-Fi.

```bash
cd mobile
npm install
cp .env.example .env.local     # mock mode by default
npm start
```

Scan the QR code with Expo Go (Android) or the Camera app (iPhone).

## Checks

```bash
npm run typecheck
npm run lint
npm test
```

## Mock and live mode

`EXPO_PUBLIC_API_MODE` in `.env.local` chooses the API:

- `mock`: a fake API inside the app, with the same demo accounts and rules as the web mock.
  Its data resets when the app reloads.
- `live`: the FastAPI backend at `EXPO_PUBLIC_API_BASE_URL` (use the computer's Wi-Fi
  address, not `localhost`).
