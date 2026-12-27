# Deployment, Security, Local Testing & Rollback

## 1. GitHub Pages vs Cloudflare Worker URL (How Hosting Works)

- **Why do you deploy your own Worker URL?** Static GitHub Pages hosts only the configuration UI in [`docs/`](../docs/index.html) (`.nojekyll` included). Artwork resolution, secret provider keys (`TMDB_API_KEY`, `TVDB_API_KEY`, `FANART_API_KEY`, `MDBLIST_API_KEY`), Cloudflare Images composition, and R2 caching run on your own free **Cloudflare Worker** (`npx cf deploy`).
- If you open the configurator directly on your Worker domain (`https://unifiedposter.<subdomain>.workers.dev/`), **Worker Base URL** auto-detects `window.location.origin` with zero manual entry.
- If you host the UI on **GitHub Pages** (**Settings -> Pages -> Deploy from a branch -> `main` -> `/docs`**), enter your deployed Worker URL in **Worker Base URL** so search, live preview, and generated templates point to your Worker. (`POST /api/setup` token sealing remains same-origin on the Worker.)

## 2. Should You Host on Cloudflare & How to Protect Your Worker

**Yes — hosting on Cloudflare Workers Free is strongly recommended for live artwork**, while GitHub Pages (`docs/`) acts strictly as a static Bring-Your-Own-Worker (BYOW) configurator for the community so strangers never pressure your Worker.

### Cloudflare Billing Safety & Deployment Modes

| Mode | Services Used | Payment Card Needed? | Hard Spending Protection | Deploy Command |
|---|---|---|---|---|
| **Default Free Mode (Recommended)** | Workers Free + Images Free + Workers Edge Cache (`ArtworkCacheTier`) | **No** | **Yes:** Cloudflare hard-stops Images at `5,000`/mo (`9422` error) & Workers at `100k`/day (`$0.00` max risk) | `npx cf deploy` |
| **Optional R2 Mode** | Same + R2 30-day L2 & LKG cache (`unifiedposter-artwork`) | Yes (Cloudflare PAYG card on file) | **No R2 hard cap:** Set Cloudflare billing alerts + strict lockdown (`REQUIRE_SIGNED_PUBLIC_URLS="true"`) | `npx cf deploy -m r2` |

### Method 1: Manual Deployment via Cloudflare Dashboard Website (Recommended, Zero Card)

1. Open [Cloudflare Dashboard](https://dash.cloudflare.com/) -> **Workers & Pages -> Create -> Import a repository** (connect your fork/copy of `Unified-Poster--Addon`).
2. Configure the build settings cleanly:
   - **Worker name:** `unifiedposter`
   - **Build command:** `npm run build`
   - **Deploy command:** `npx cf deploy` *(card-free Workers Free + Images Free + Edge Cache)*
   - Leave R2 disabled (`ALLOW_PAID_SERVICES="false"`).
3. Click **Deploy** to publish `https://unifiedposter.<your-subdomain>.workers.dev`.
4. Open **Workers & Pages -> `unifiedposter` -> Settings -> Variables and Secrets** and add these encrypted **Secret** values (none require a card):
   - **Security secrets:**
     - `ADMIN_TOKEN` — 64 random hex chars (generate locally: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
     - `POSTER_SIGNING_SECRET` — another 64 random hex chars
   - **Provider API keys:**
     - `TMDB_API_KEY`, `FANART_API_KEY`, optional `TVDB_API_KEY`, `MDBLIST_API_KEY`, `MAL_CLIENT_ID`
5. Open your live Worker UI (`https://unifiedposter.<your-subdomain>.workers.dev/`):
   - Enter your `ADMIN_TOKEN` under **Admin Token** *(you can leave the 4 API key inputs blank so your token uses your encrypted Worker Secrets directly)*.
   - Pick your presets (`TVDB Anime`, `Logo Order`, etc.) and click **Generate URLs**.
   - Copy **Global One-URL (UnifiedMeta)** (`/up1.<token>/poster?...`) and paste it into `UNI-Metadata-Sync`.
6. **Lock Down Against Strangers & Bots:** Back in **Cloudflare Dashboard -> `unifiedposter` -> Settings -> Variables and Secrets**, add plaintext Variable **`REQUIRE_SIGNED_PUBLIC_URLS`** = **`true`** (save & deploy version).
   - Once set, unsigned `/poster`, unauthenticated `POST /api/setup` (`403 setup_locked`), and server-key `/api/search` (`403 search_locked`) reject strangers with `0` upstream or Images cost across all 10 of your devices.

### Method 2: Manual CLI Deployment (Alternative)

```bash
npm ci
npx cf auth login
npm run deploy
# Then add secrets via CLI or Dashboard:
# npx cf workers secrets update ADMIN_TOKEN --worker unifiedposter --type secret_text --text "<value>"
# npx cf workers secrets update POSTER_SIGNING_SECRET --worker unifiedposter --type secret_text --text "<value>"
# npx cf workers secrets update TMDB_API_KEY --worker unifiedposter --type secret_text --text "<value>"
```
7. **Complete Teardown Anytime:** Deleting the Worker (`npx cf workers delete unifiedposter`) immediately stops all Workers and Images usage. If R2 was enabled, also delete `unifiedposter-artwork`.

### 10-Device Scaling & Single-Addon UnifiedMeta Setup

- Install **ONLY [`UnifiedMeta`](https://uni-metadata-sync.newkid.workers.dev/)** across your 10 Stremio / Nuvio devices (Phone, TV, Tablet, Web), with [**Dupur Matinee**](https://dupur-matinee.newkid.workers.dev/) optionally imported through [**MidnightIgnite AIOMetadata**](https://aiometadatafortheweebs.midnightignite.me/configure/).
- When self-hosting UnifiedPoster, paste your sealed UnifiedPoster Global One-URL into `UNI-Metadata-Sync`'s **Custom Poster URL** (`POSTER_URL_TEMPLATE` or setup UI -> Custom Poster URL, omitting `&fb=` for `0 ms` miss fallback).
- Device #1 triggers at most `1` cold Worker call; `UNI-Metadata-Sync`'s edge cache (`caches.default`) + UnifiedPoster's L1 Edge (`ArtworkCacheTier`) + `ETag` `304` (and optional L2 R2) serve Devices #2–#10 with `0` extra Images transforms.
- Typical 10-device usage fits comfortably inside `10,000` req/day (`~1,000` edge-miss req/device/day headroom) and `3,000` monthly transforms.

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run build
npm run deploy:dry-run
npm run verify:resources
# When explicitly authorized:
npx cf deploy
```

## 3. Local Testing (`cf dev` & Mocked Vitest)

- Copy `.dev.vars.example` to `.dev.vars` (gitignored) and run `npm run dev` (`http://127.0.0.1:8788/`).
- `npm test` runs all unit, integration, contract, regression, visual, and security suites with mocked bindings (`0` live Cloudflare Images transforms).
- `npm run benchmark` boots local `workerd` (`cf dev`) and records empirical timings in `benchmarks/results/local-workerd-benchmark.json`.

## 4. Security Controls Summary

- **Tenant Isolation:** User keys seal into HKDF + AES-256-GCM `up1.` path tokens; TVDB bearer tokens are cached per `sha256(apiKey)`; `up1.` responses carry `Cache-Control: private` and bypass shared Workers Caching.
- **SSRF & Open Redirect Lock:** Strict `https://`, `TRUSTED_ARTWORK_HOSTS` allowlist on `?fb=`/`?still=`, `redirect: "manual"`, private-IP blocking, and full HMAC query/route signing.
- **Zero Telemetry & Strict CSP:** `observability.enabled: false` and `docs/_headers` CSP (`default-src 'self'`, `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`).

## 5. Instant Rollback & Known Limitations

- **Client Rollback:** Remove UnifiedPoster's URL in UnifiedMeta/AIOMetadata/Nuvio or revert to Posters+; native IDs and catalogs remain untouched.
- **Worker Rollback:** Roll back deployment version in Cloudflare Dashboard, or bump `RENDERER_COMPAT_VERSION` in `src/config/defaults.ts` instead of purging R2.
- **Known Limitations:** Live Cloudflare staging (`Cf-Cache-Status: HIT` & `.draw()` billing units) and USB 5G phone tests are pending authorized staging deployment; Cloudflare production `IMAGES.text()` requires a hosted `font` URL (gracefully degrades if omitted); and Miniflare's local `cf dev` `IMAGES` simulator (`imagesLocalFetcher`) skips `imageIndex !== 0` `.draw()` overlay layers locally while reporting accurate `x-unifiedposter-transforms` and `x-unifiedposter-logo-action` headers (full multi-layer overlay compositing executes on deployed Cloudflare Workers).
