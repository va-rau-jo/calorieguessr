### Running generate_daily_game.js

Run the following command:

```
node src/server/generate_daily_game.js
```

This will ensure daily games exist for today plus a 7-day lookahead buffer, skipping dates that already exist in Firestore, validating that all five food image URLs return HTTP 200, and uploading any missing dates.

Optional environment variables / CLI flags:
- `DAILY_GAME_DATE` / `--date YYYY_MM_DD`: Start/target date (defaults to today in `America/Los_Angeles`; when set without a lookahead value, only that single date is targeted).
- `DAILY_GAME_LOOKAHEAD_DAYS` / `--lookahead-days N`: Number of upcoming days after the start date to pre-generate (`0`–`30`; defaults to `7` when `date` is unset, `0` when `date` is set).
- `DAILY_GAME_FORCE` / `--force`: Overwrite existing `dailyFoods/{date}` documents instead of skipping them.

### Required for offline server functionality:

#### serviceAccountKey.json (or `FIREBASE_SERVICE_ACCOUNT_JSON`)

The `serviceAccountKey.json` file is required for local server functionality. In CI (such as `.github/workflows/generate-daily-game.yml`), set `FIREBASE_SERVICE_ACCOUNT_JSON` to the service account JSON string (or its base64-encoded form) instead.

To obtain the `serviceAccountKey.json` file:

1. Go to the Firebase Console.
2. Select your project.
3. Navigate to Project Settings > Service Accounts.
4. Click on the "Generate new private key" button.
5. Save the generated JSON file as `serviceAccountKey.json` in the `src/server` directory.

#### FatSecret API

You need to whitelist the server's IP address in the FatSecret API settings.

#### N8n Setup

npm install n8n

### Firebase Cloud Functions Feasibility & `$0` Cost Verification

`generate_daily_game.js` cannot be deployed to Firebase Cloud Functions while guaranteeing strict `$0` charges, so **no Firebase Cloud Functions deployment or billing upgrade was performed**:

- **Spark plan (`$0` hard-capped)**: Cloud Functions (1st and 2nd gen) and Cloud Scheduler triggers are unavailable on Spark, and Spark blocks outbound networking to non-Google APIs (`oauth.fatsecret.com`, `platform.fatsecret.com`).
- **Blaze plan (pay-as-you-go) has no instantaneous `$0` hard cap**:
  - **Google Cloud Budget Alerts** only send notifications and do not stop billing or pause execution.
  - **Firebase Service-Level Spend Caps** have usage-reporting latency (minutes to hours), meaning usage incurred before the cap triggers is still billed, and spend caps do not cover underlying Google Cloud infrastructure.
- **Underlying GCP billing-account quotas and non-`$0` risks**:
  - **Artifact Registry (`gcf-artifacts`)**: Only **0.5 GB/month** free per billing account (`$0.10/GB-month` thereafter); Node.js function container images and retained layers can exceed 0.5 GB even with zero invocations.
  - **Cloud Storage (`gcf-sources` / `gcf-v2-sources`)**: Always Free storage (5 GiB-months) applies only to single-region Standard buckets in `us-west1`, `us-central1`, or `us-east1`; multi-region buckets have no free tier.
  - **Secret Manager**: **6 active secret versions/month** free per billing account (`$0.06/version/month` thereafter), compared to **5 required secrets** (`GEMINI_API_KEY`, `FATSECRET_CLIENT_ID`, `FATSECRET_CLIENT_SECRET`, `GOOGLE_SEARCH_API_KEY`, `GOOGLE_SEARCH_ENGINE_ID`), leaving minimal headroom for key rotation.
  - **Cloud Scheduler**: **3 free jobs/month** per billing account (`$0.10/job/month` thereafter).
  - **Cloud NAT**: Required if FatSecret API IP allowlisting needs a static outbound IP, incurring monthly and per-GB charges with no free tier.

Run `node src/server/generate_daily_game.js` (or `npm run server`) locally or on an existing `$0` host instead.
