# Deploy Shop'n'Pay on Render

The root `render.yaml` creates a Docker web service and a managed PostgreSQL 17
database in Singapore. Render provides the public HTTPS address and
certificate, so you don't need Docker Desktop, Caddy, a VPS or a domain name.
The same web service serves the frontend and API.

## Free demo limits

The supplied Blueprint explicitly selects **Free** for both resources. Review
the plans on Render before launching. Render's free web service sleeps after
15 minutes without traffic and can take about one minute to wake. The free
database expires after 30 days. This setup is for a first demo, not permanent
mobile-app production hosting. See [Render's current free-tier limits](https://render.com/docs/free).

For a public app release, choose suitable paid web/database plans and update
the Blueprint's `plan` values to match; otherwise a later Blueprint sync can
restore the declared free plans. Review current pricing in your Render account.

## 1. Sign in and deploy the Blueprint

The deployment files must first be committed and pushed to
`Vaibhavi-2k3/Shop-n-Pay`, branch `main`.

1. Open **https://dashboard.render.com/** and sign in or create an account.
2. Choose **New → Blueprint**.
3. Connect GitHub and authorize Render to access the private repository
   **Vaibhavi-2k3/Shop-n-Pay**. If it is missing from the list, update the Render
   GitHub app's repository access and include this repository.
4. Connect that repository, choose branch **main**, and use Blueprint path
   **render.yaml**. Choose a Blueprint name, for example `shop-n-pay-demo`.
5. Review the proposed `shop-n-pay` web service and `shop-n-pay-db` database.
   Confirm that both are on the **Free** plan, then click **Deploy Blueprint**.
6. Wait for the database to be available and the web service to show **Live**.
7. Copy the web service's actual HTTPS URL from Render. It will resemble
   `https://shop-n-pay-<suffix>.onrender.com`; the exact hostname is assigned by
   Render and should not be guessed.

The database connection is wired automatically using the internal connection
string. The application supports Render's standard PostgreSQL URL and selects
its installed psycopg 3 driver. The container runs migrations before starting
the API and binds to Render's `PORT` environment variable. `/ready` is the
deployment health check. The database accepts private-network connections only.

Do **not** upload your laptop's `.env` or replace the managed `DATABASE_URL`
with its laptop address. Blueprint environment settings provide the required
configuration. The two native app origins are already allowed by CORS:

```json
["https://localhost", "capacitor://localhost"]
```

## 2. Verify the service

Once the service is Live, open its URL and test:

- `/health` — should report `status: healthy`.
- `/ready` — should report `status: ready` and `database: connected`.
- `/` — should load the shopping interface.

For a key-free test, select **Demo Catalog**, **USD**, query **wireless
headphones**, and budget **100**, then choose **Find Products**.

For an automated deployment check, from `backend/` with the Python dependencies
installed, run:

```powershell
python -m scripts.verify_deployment "https://YOUR-ACTUAL-SERVICE.onrender.com" --demo-search
```

This checks liveness, database readiness, both native CORS origins and a
database-backed demo search. It saves one demo session and makes no Gemini or
SerpApi requests. Omit `--demo-search` for read-only checks.

## 3. Enable optional live search and AI

In the Render web service's **Environment** settings, add your own values for:

- `SERPAPI_API_KEY` — live product discovery.
- `GEMINI_API_KEY` — shopping-intent analysis and AI comparisons.
- `GEMINI_MODEL` — optionally override the configured default model.

Save and redeploy. These values belong in Render's environment settings, not
Git, mobile build configuration or chat. The demo catalog works without keys.

## 4. Use the deployed URL in Android and iOS builds

Return to the project root and set the public URL in your build terminal:

```powershell
$env:MOBILE_API_URL="https://YOUR-ACTUAL-SERVICE.onrender.com"
npm run mobile:sync
```

Use the origin only, with no `/api` suffix. Then follow
[the Android/iOS build instructions](MOBILE_APPS.md), or enter this same URL
when running the **Build Android APK** GitHub Actions workflow.

On a free instance, open `/ready` and wait for it to respond before testing
the installed app after a long idle period. A cold start can exceed the
mobile frontend's 45-second request timeout; resume after the server wakes.

## Troubleshooting

- **Repository missing:** authorize the private repository in the Render GitHub app.
- **Build/deployment failed:** open the web service's logs. Confirm that the
  database is available in the same region and `DATABASE_URL` comes from the
  Blueprint, not a copied localhost value.
- **Unhealthy after startup:** inspect migration logs, then check `/ready`.
  Migration failures stop the container rather than serving an unmigrated app.
- **Phone cannot connect:** confirm that `MOBILE_API_URL` is the actual HTTPS
  origin and the deployed `CORS_ORIGINS` includes both native origins.
- **Database stopped after the demo period:** the free database expires after
  30 days; upgrade before expiry if its data needs to be retained.

Changes to the backend, web frontend, Dockerfile or Blueprint on `main` trigger
a new web deployment. Native-only changes don't rebuild the backend. A new
mobile binary is still required when changing bundled mobile code or its API
origin.
