# SpendPilot AI

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A shopping-assistant MVP with a FastAPI/PostgreSQL backend and a responsive,
installable web frontend for phones, tablets, and laptops.
Discover demo or live Google Shopping listings, rank them by query relevance and
budget, and compare the results. Optional Gemini integration interprets shopping
intent and explains the top eligible options with listing-text citations.
Catalog eligibility and baseline ranking remain deterministic. In-stock demo
items can be tried with Razorpay test checkout; external listings are comparison-only.

## Features

- Enter a shopping request, maximum budget, and USD or INR currency.
- Search a built-in demo catalog or live Google Shopping listings via SerpApi.
- Save sessions/products in PostgreSQL and compare budget-filtered recommendations.
- Use Gemini to interpret shopping intent and explain eligible products with
  verified listing-text citations, with an explicit rule-based fallback.
- View a responsive browser interface with product cards, comparison summaries,
  suggested picks, and external listing links.
- Cancel slow searches, explicitly resume unfinished searches, and restore the
  last search/results after a refresh on the same browser.
- Install as a PWA on supported browsers and view saved results offline.
- Serve the frontend and API together, with Docker and optional automatic HTTPS.
- Package as **Shop'n'Pay** for Android and iOS using the included Capacitor
  native projects. See [Android/iOS build and download instructions](docs/MOBILE_APPS.md).
- Run a Razorpay **test-mode** checkout for in-stock USD or INR demo items with signed,
  server-verified payment confirmation (not a real purchase or delivery).

## Tools and AI services

| Tool/service | How the project uses it |
| --- | --- |
| Google Gemini API | Structured shopping-intent extraction and grounded comparisons of up to five eligible products. Model selected by `GEMINI_MODEL`. |
| SerpApi Google Shopping | Retrieves live USD/INR listings, then normalizes prices, merchants, images, and product links. |
| FastAPI and Pydantic | HTTP API, validated request/response contracts, and interactive API documentation. |
| PostgreSQL, SQLAlchemy, Alembic | Persistent shopping data, transactional writes, concurrency controls, and schema migrations. |
| HTML, CSS, JavaScript | Functional browser interface; no frontend build step. |
| Docker Compose | Local PostgreSQL service and persistent database volume. |
| pytest and httpx | Backend/provider tests and API integration verification. |

## Get the source

```shell
git clone https://github.com/Vaibhavi-2k3/Shop-n-Pay.git
cd Shop-n-Pay
```

## Quick start: laptop and phone with Docker

Requires a running Docker engine and Docker Compose. From the project root:

1. Copy `.env.example` to `.env` and replace the database password. Keep the
   password in `DATABASE_URL` consistent. Provider keys are optional for the demo.
2. Start the complete app:

   ```powershell
   docker compose up --build -d --wait
   ```

   This starts PostgreSQL, applies migrations, and serves both the frontend and
   API on port 8000. `docker compose logs web` shows startup errors.

3. On your laptop, open **http://localhost:8000**. For a key-free search choose
   **Demo Catalog**, **USD**, query **wireless headphones**, and budget **100**.
4. Connect your phone to the same Wi-Fi network. Find your laptop's Wi-Fi IPv4
   address (`ipconfig` on Windows), then open **http://<laptop-IP>:8000** on the
   phone, for example `http://192.168.1.20:8000`. Allow inbound TCP port 8000 on
   your private network if the firewall blocks it. Guest-network client
   isolation may also prevent device-to-device access.

Both devices use the same app address for the frontend and API. No frontend API
URL or CORS change is needed. Never use `localhost` or `127.0.0.1` on the phone
to refer to your laptop. The laptop must remain running for local Wi-Fi access.

Set `APP_PORT` to change the app port. PostgreSQL remains bound to laptop
loopback on port 5433. The container uses hostname `db` and database port 5432;
if the password contains URL-special characters, set `DOCKER_DATABASE_URL` to
the container URL with a URL-encoded password, as shown in `.env.example`.

`docker compose down` stops the app and retains the database volume.

## Local setup without containerizing the API

Requires Python 3.11+ and Docker Compose. Run these commands from the project root.

1. Create and activate a virtual environment:

   ```powershell
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install -r backend/requirements.txt
   ```

2. Copy `.env.example` to `.env`. Set matching passwords in `POSTGRES_PASSWORD`
   and `DATABASE_URL`. URL-encode special characters in the URL password. Set
   `SERPAPI_API_KEY` to enable live discovery; demo searches do not need it.
   Set `GEMINI_API_KEY` to enable AI intent analysis and comparisons.

3. Start PostgreSQL:

   ```powershell
   docker compose up -d --wait db
   ```

4. From `backend/`, migrate and start the API:

   ```powershell
   python -m alembic upgrade head
   python -m uvicorn app.main:app --reload --host 0.0.0.0
   ```

5. Open http://127.0.0.1:8000. FastAPI also serves the frontend; no separate
   frontend server is required. On a phone on the same Wi-Fi network, use
   `http://<laptop-IP>:8000` as described above.

API documentation is at http://127.0.0.1:8000/docs.
Demo and live searches support USD and INR. External listings have unverified
stock and are comparison-only.

### macOS/Linux terminal commands

Follow the same setup steps above, using these commands for the virtual
environment and configuration copy:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
cp .env.example .env
```

On Windows, the equivalent configuration-copy command is:

```powershell
Copy-Item .env.example .env
```

Edit `.env` before starting Docker. Run API commands from `backend/`; run the
Docker commands from the repository root. Activate the virtual environment in
each new terminal (`source .venv/bin/activate` on macOS/Linux or
`.\.venv\Scripts\Activate.ps1` on Windows, from the repository root).

### Judge walkthrough: working build without API keys

1. Complete local setup and open http://127.0.0.1:8000.
2. Enter **wireless headphones**, budget **100**, currency **USD**, source
   **Demo Catalog**.
3. Click **Find Products**. The app creates a database session, discovers and
   saves matching demo products, ranks them, and displays product cards.
4. With no Gemini key, the interface explicitly identifies the rule-based
   fallback. Add your own Gemini key and restart the API to enable AI analysis.
5. For live search, add your own SerpApi key, restart the API, choose
   **Live Shopping Search**, and try INR with a budget of **5000**.

This is a functioning local build backed by the API and database, not a static
mockup. `/health` checks API liveness; `/ready` checks database connectivity.

### Troubleshooting

- **Cannot connect to API:** start Uvicorn from `backend/` or start the Docker
  stack, then open the frontend on port 8000. For separate hosting, check the
  API origin and CORS settings below.
- **Database unavailable:** confirm Docker Desktop/the Docker engine is running
  and `docker compose ps` shows a healthy database. The URL uses host port 5433.
- **Database authentication fails after changing `.env`:** PostgreSQL retains
  the password set when its existing volume was initialized. Use that password
  in `DATABASE_URL` or update the database role password intentionally.
- **AI/live search unavailable:** check your own provider key, model access,
  and provider quota. Missing keys do not prevent demo-catalog searches.

### Separate frontend hosting (optional)

The default `frontend/js/config.js` uses `apiBaseUrl: ""`, meaning API paths are
relative to the current website. If using a separate static host, set
`apiBaseUrl` to the API origin, such as `https://api.example.com`, without an
`/api` suffix. An HTTPS frontend must use an HTTPS API.

For the optional local frontend server on port 5500, set it to
`http://<laptop-IP>:8000` (or `http://127.0.0.1:8000` for laptop-only work), then
run `python -m http.server 5500 --bind 0.0.0.0 --directory frontend` from the root.
Set the API's `.env` to a JSON array of the exact permitted frontend origins:

```dotenv
CORS_ORIGINS=["http://localhost:5500","http://192.168.1.20:5500","https://shop.example.com"]
```

Replace the sample addresses with yours and restart the API after changes.
This setting is unnecessary for same-origin hosting. Frontend configuration is
public; only the backend environment should contain provider credentials.

## Hosted HTTPS and app installation

For managed hosting with an assigned HTTPS URL, use the included
[`render.yaml` Blueprint and Render deployment guide](docs/DEPLOY_RENDER.md).
It provisions the app and PostgreSQL together. Its free plans are intended
for a demo: the web service sleeps on idle and the database expires after
30 days. The following Caddy instructions are for self-hosting on your own server.

For access beyond your Wi-Fi network, deploy the stack to a server with a
public hostname. The optional Caddy overlay provides HTTPS for the entire app:

1. Point your domain's DNS to the server and make ports 80 and 443 reachable.
2. Set `APP_DOMAIN=shop.example.com` in the server's `.env`.
3. With Docker Compose 2.24 or newer, run:

   ```shell
   docker compose -f docker-compose.yml -f compose.https.yml up --build -d --wait
   ```

4. Open `https://shop.example.com` on either device. Caddy obtains and renews
   the certificate. This overlay exposes the app through Caddy rather than
   publishing the web container's port directly. It persists certificates in
   Docker volumes. `/health` checks liveness; `/ready` checks the database.

On Android Chrome and supported laptop browsers, use **Install app** when it
appears or the browser's installation menu. On iPhone Safari, use **Share →
Add to Home Screen**. Installation and service workers require HTTPS, with a
localhost exception for development; plain HTTP over a Wi-Fi IP supports
shopping but not the offline/PWA features.

After one successful online visit, the service worker caches the interface.
The last search and product text are saved in local browser storage, labelled
with their saved time when offline. External product images are not cached.
Fresh searches, prices, and AI responses require a connection. The worker never
caches API responses or POST requests. Bump `CACHE_NAME` in `frontend/sw.js`
when releasing a changed offline shell; close existing tabs to activate a
waiting update. Regenerate PNG icons with `python scripts/generate_icons.py`.

Saved searches belong to that browser and origin; they are not account-based
cross-device history. Clearing site data clears the saved copy. Cancellation
stops the browser waiting but cannot undo a server request already in progress.
Requests time out after 45 seconds. Reload only reads saved results; explicit
**Resume saved search** continues the saved stage, checks for already-saved
discovery, and does not create a new session when its ID is known. If session
creation itself loses its response, its ID is unknown and an explicit resume
can create another session. **Refresh saved results** reads existing catalog
results; use **Find Products** for a new live search and updated listings.

## Tests

Create the separate test database once, from the project root:

```powershell
docker compose exec -T db createdb -U spendpilot spendpilot_test_db
```

Then, from `backend/` with the virtual environment activated:

```powershell
python -m scripts.initialize_test_db
python -m pytest -q
python -m alembic check
```

The tests require the local PostgreSQL service. Most database tests roll back
their transactions; concurrency tests use independently committed test sessions
and delete those sessions afterward.

### Browser/mobile checks

The web frontend needs no Node build step. Node.js 22+ is used for native mobile
packaging and the optional Playwright checks. From the project root:

```shell
npm ci
npx playwright install chromium webkit
npm run test:browser -- --workers=2
```

The suite starts a static test server and mocks API responses, so it needs
neither database nor provider keys. It covers laptop Chromium, Android Chrome
emulation and iPhone WebKit emulation; widths 320/375/390/768/1366; search,
collapse/expand details, cancellation, timeouts, lost responses, explicit
resume, GET-only refresh recovery, and a real service-worker offline reload.
Browser emulation complements checks on physical devices.

### Verify real SerpApi integration

From `backend/`, run:

```powershell
python -m scripts.verify_live_serpapi
```

This makes one real search per market (USD/INR), exercises session creation,
product saving/retrieval, recommendations, and comparisons through FastAPI,
and verifies that external listings cannot be checked out. It uses
`spendpilot_test_db` and rolls back verification rows.

## Discovery behavior

- Queries are trimmed; supported currencies are USD/INR and budgets are positive
  whole numbers up to 2,147,483,647.
- Provider results are checked against database field sizes and price precision.
- Rediscovery updates existing listings by URL, preserves their IDs, and records
  `last_seen_at`. Listings absent from a later search are retained as historical
  results; their prices and stock are not treated as newly verified.
- Changed/new listings invalidate saved recommendations. Generate recommendations
  again before fetching an updated comparison; the frontend does this automatically.
- Database uniqueness and per-session row locks protect concurrent discovery and
  recommendation writes. Search requests finish before the write lock is acquired.
- Prices support Western grouping and Indian grouping such as `₹1,23,456.00`.
- Products with no matching query terms are excluded from recommendations.

## Gemini shopping intelligence

Add these values to your local `.env` and restart the API:

```dotenv
GEMINI_API_KEY=your-google-ai-studio-key
GEMINI_MODEL=gemini-3.8-flash
```

The integration calls Google's Gemini REST API using the existing `httpx`
dependency. The model is configurable; choose a model that supports structured
JSON output with `generateContent`/`responseJsonSchema`.

The frontend automatically runs this sequence:

1. Create the shopping session with the original query, budget, and currency.
2. `POST /api/shopping-sessions/{id}/intent` extracts a concise search query,
   use case, and stated preferences. The search query drives discovery/ranking;
   Gemini cannot change the entered budget or currency.
3. Discover products and generate baseline recommendations.
4. `POST /api/shopping-sessions/{id}/ai-comparison` explains up to the top five
   eligible products and suggests a pick. Explanations must reference exactly
   those product IDs and cite verbatim text from their names/descriptions.

AI explanations are supplemental: they cannot write prices, stock status,
catalog ranking scores, or checkout eligibility. Prices, stock notices, and
checkout links in the interface always use the catalog response. Listing quotes
are verified against the provided text; natural-language interpretations are
model-generated and are not independent feature/stock verification.

Intent is stored on the session and cannot be changed after discovery. Comparison
responses are cached against their product/context snapshot and model name.
Changed listings invalidate the cache, and a response is discarded if its
snapshot changed during inference. No database connection/row lock is held while
waiting for Gemini. Product descriptions sent to Gemini are capped at 4,000
characters per listing; URLs, images and API credentials are not prompt content.

Without a key, or on timeout, quota failure, blocked/incomplete output, or invalid
citations, the interface explicitly falls back to the original query and
rule-based recommendations. No API credentials or raw provider errors are
returned to the browser. Empty recommendation sets do not trigger a model call.

### Verify real Gemini integration

After configuring the key and migrating both databases, run from `backend/`:

```powershell
python -m scripts.verify_live_gemini
```

This runs real Gemini intent/comparison requests with the demo catalog and
`spendpilot_test_db`, verifies cached comparisons, and rolls back verification
rows. The normal automated test suite mocks Gemini and does not consume quota.

## Razorpay test checkout

Add `RAZORPAY_KEY_ID` (`rzp_test_...`) and `RAZORPAY_KEY_SECRET` from a
Razorpay test account to `.env`, then restart the app. Search the **Demo
Catalog** in **INR** (or USD with an international-enabled account), choose an
in-stock item and select **Test checkout**.
Razorpay Checkout collects the test payment; the server checks the signed
callback **and** fetches the captured payment from Razorpay before completing
the order. If USD is unavailable on your Razorpay account, enable international
payments with Razorpay or use a test account that supports USD.

Optionally add `RAZORPAY_WEBHOOK_SECRET` and configure the `payment.captured`
event at `https://your-domain/api/checkout/webhook` for server-side
confirmation if the browser closes. Never put the key secret in frontend code.
Live keys are deliberately rejected: demo items are not real inventory and
cannot be shipped. External listings have unverified prices/stock and remain
links to the merchant; this app does not charge for them. Production payments
need real inventory, fulfillment, buyer authentication and a merchant policy.

## Current scope and submission

The shopping/discovery/comparison interface and Razorpay test checkout are
implemented. Test payments do not buy or ship products.

See [the submission description and demo-video outline](docs/SUBMISSION.md).
Local setup instructions above provide the runnable-build option; no hosted
demo or YouTube video URL has been published in this repository yet.

## License

This project's source code is available under the [MIT License](LICENSE).
Third-party services and remotely returned listing content remain subject to
their respective terms; they are not relicensed by this project's license.
