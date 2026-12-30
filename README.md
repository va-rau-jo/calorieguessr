# CalorieGuessr

A daily game where you guess the calories in five foods. The frontend is a Next.js app backed by Firebase. A separate Express server (`src/server`) builds each day's game using Gemini, FatSecret, and Google Image Search.

## Requirements

- Node.js 22+
- A Firebase project with Firestore and Authentication turned on
- A Gemini API key (server only)

## Setup

```bash
npm install
```

Environment variables are checked by [`src/envValidation.js`](src/envValidation.js). A variable counts as missing if it is unset or blank. Error messages list the names of missing variables but never their values.

### Firebase (frontend) → `.env.local`

These are checked in [`src/app/firebase/config.ts`](src/app/firebase/config.ts). They need the `NEXT_PUBLIC_` prefix because the browser reads them. You can find them in Firebase Console → Project settings → General → Your apps → SDK setup and configuration.

| Variable | Required |
| --- | --- |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | ✓ |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | ✓ |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | ✓ |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | ✓ |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | ✓ |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | ✓ |
| `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID` | |

If any required variable is missing, the home page shows a configuration error, sign-in is turned off, and no game data loads. In development the error lists the missing names. In production it shows a generic message instead.

### Server → `.env`

The server loads `.env` with `dotenv`. At startup it logs a warning for each missing variable. Any request that needs a missing service gets an HTTP 503 response.

| Variable | Used for | Source |
| --- | --- | --- |
| `GEMINI_API_KEY` | Food generation | [Google AI Studio](https://aistudio.google.com/api-keys) |
| `FATSECRET_CLIENT_ID` | Nutrition lookup | [FatSecret Platform](https://platform.fatsecret.com) |
| `FATSECRET_CLIENT_SECRET` | Nutrition lookup | FatSecret Platform |
| `GOOGLE_SEARCH_API_KEY` | Food images | [Google Cloud Console](https://console.cloud.google.com/apis/credentials) |
| `GOOGLE_SEARCH_ENGINE_ID` | Food images | [Programmable Search Engine](https://programmablesearchengine.google.com) |

To generate daily games you also need a Firebase service account key at `src/server/serviceAccountKey.json`. See [`src/server/README.md`](src/server/README.md).

> `.env*` and `serviceAccountKey.json` are gitignored. Never commit them.

### Mock mode

Set `NEXT_PUBLIC_E2E_MOCK=true` to skip Firebase and use built-in mock foods. No credentials are needed in this mode.

## Running

```bash
npm run dev      # frontend on http://localhost:3000
npm run server   # Express API on http://localhost:3001
```

Production:

```bash
npm run build
npm run start
ngrok http 3000  # optional public tunnel
```

## Testing

```bash
npm run test:unit                        # node:test, tests/unit
npx playwright install chromium          # first time only
npm run test:e2e                         # Playwright, tests/e2e
```

The E2E test builds the app in mock mode into `.next-e2e`, serves it on port 3099, and plays a full game. It needs no secrets.

## CI

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs the unit tests and the Playwright E2E test as parallel jobs on every push. If the E2E test fails, its traces are uploaded as a build artifact.

## GitHub Pages Deployment

[`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) builds a static export (`out/`) and deploys it to GitHub Pages on every push to `main` (or manual dispatch).

- **GitHub Actions variables**: Configure the `NEXT_PUBLIC_FIREBASE_*` variables listed under [Firebase (frontend)](#firebase-frontend--envlocal) as repository Actions variables (`vars`) or secrets (`secrets`) in **Settings → Secrets and variables → Actions**.
- **Local static build**:
  ```bash
  GITHUB_PAGES=true NEXT_PUBLIC_BASE_PATH=/calorieguessr npm run build
  ```
- **Firebase Auth**: Ensure `va-rau-jo.github.io` is listed under **Firebase Console → Authentication → Settings → Authorized domains** for Google Sign-In on the live Pages site.

## Daily Generation & GitHub Actions Cron

[`.github/workflows/generate-daily-game.yml`](.github/workflows/generate-daily-game.yml) runs `node src/server/generate_daily_game.js` daily at **23:30 UTC** (before UTC midnight) and on manual `workflow_dispatch`. Before writing to Firestore, the generator validates that all five food image URLs return HTTP 200.

- **GitHub Actions secrets**: Configure `GEMINI_API_KEY`, `FATSECRET_CLIENT_ID`, `FATSECRET_CLIENT_SECRET`, `GOOGLE_SEARCH_API_KEY`, `GOOGLE_SEARCH_ENGINE_ID`, and `FIREBASE_SERVICE_ACCOUNT_JSON` (raw JSON or base64-encoded JSON) in **Settings → Secrets and variables → Actions**.

The daily game generator (`src/server/generate_daily_game.js`) is **not** deployed to Firebase Cloud Functions because strict `$0` charges cannot be guaranteed:

- **Spark plan (`$0`)** does not support Cloud Functions, scheduled triggers, or outbound requests to non-Google APIs (FatSecret).
- **Blaze plan (pay-as-you-go)** has no instantaneous `$0` hard cap (Budget Alerts are notification-only; Service-Level Spend Caps have reporting latency and exclude underlying GCP resources such as Artifact Registry, Cloud Storage, Secret Manager, Cloud Scheduler, and Cloud NAT).

See [`src/server/README.md`](src/server/README.md) for the full cost and quota breakdown.
