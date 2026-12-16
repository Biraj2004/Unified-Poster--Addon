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

### Step-by-Step Cloudflare Free Deployment

1. Authenticate CLI: `npx cf auth login`
2. Verify `ALLOW_PAID_SERVICES="false"` and default project caps (`10,000` req/day [`10%`], `3,000` Images transforms/mo) leave full headroom for `UNI-Metadata-Sync`.
3. **(Optional — Skip unless enabling R2 Mode):** Provision dedicated R2 bucket `unifiedposter-artwork`: `npx cf r2 buckets create unifiedposter-artwork` (do **not** touch `UNI-Metadata-Sync` buckets or DNS).
4. Deploy atomically with your filtered secrets (`npm run deploy:setup` on Windows PowerShell reads `.dev.vars`, uploads only the 7 allowed Worker secrets via an ephemeral `--secrets-file` cleaned up immediately on exit without echoing values or touching private test URLs):
   - Required security: `ADMIN_TOKEN` (64 hex chars), `POSTER_SIGNING_SECRET` (64 hex chars)
   - Artwork keys: `TMDB_API_KEY`, `FANART_API_KEY`, optional `TVDB_API_KEY`, `MDBLIST_API_KEY`, `MAL_CLIENT_ID`
5. Or deploy code manually without `.dev.vars` sync:
   - Card-free default: `npx cf deploy`
   - Or with R2: `npx cf deploy -m r2`
6. **Lock Down Against External / Bot Quota Drain:**
   - Open your deployed Worker UI (`https://unifiedposter.<your-subdomain>.workers.dev/`), enter your `ADMIN_TOKEN` (leave provider boxes empty to use Worker Secrets, or override per-token), and copy your sealed **`/up1.<token>/poster?...`** Global One-URL template.
   - Then run **`npm run deploy:lock`** (or set `REQUIRE_SIGNED_PUBLIC_URLS="true"` in `.dev.vars` / Dashboard) to deploy with `REQUIRE_SIGNED_PUBLIC_URLS="true"`.
   - Once enabled, unsigned `/poster`, unauthenticated `POST /api/setup` (`403 setup_locked`), and server-key `/api/search` (`403 search_locked` unless requester supplies `x-tmdb-key` or `x-admin-token`) reject strangers immediately (`0` upstream calls, `0` R2 reads, `0` Images transforms), while your sealed `/up1.<token>` URL works seamlessly across all 10 of your devices.
7. **Complete Teardown Anytime:** Deleting the Worker (`npx cf workers delete unifiedposter`) immediately stops all Workers and Images usage. If R2 was enabled, also delete `unifiedposter-artwork`.

### 10-Device Scaling & Single-Addon UnifiedMeta Setup

- Install **ONLY `UNI-Metadata-Sync`** across your 10 Stremio / Nuvio devices (Phone, TV, Tablet, Web).
- Paste your sealed UnifiedPoster Global One-URL into `UNI-Metadata-Sync`'s **Custom Poster URL** (`POSTER_URL_TEMPLATE` or `/setup` -> Poster URL, omitting `&fb=` for `0 ms` miss fallback).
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
