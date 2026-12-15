# Deployment, Security, Local Testing & Rollback

## 1. GitHub Pages Deployment (`docs/`)

- Static configurator UI assets live in [`docs/`](../docs/index.html) (`.nojekyll` included).
- In GitHub repository **Settings -> Pages**, choose **Deploy from a branch -> `main` -> `/docs`**.
- When loaded from `https://<user>.github.io/<repo>/`, set **Worker Base URL** to your Cloudflare Worker origin for live search/previews. (`POST /api/setup` token sealing remains same-origin on the Worker.)

## 2. Cloudflare Worker Deployment (`cloudflare.config.ts`)

1. Provision dedicated R2 bucket `unifiedposter-artwork` (do **not** touch `UNI-Metadata-Sync` buckets or DNS).
2. Confirm `ALLOW_PAID_SERVICES="false"` and default project caps (`10,000` req/day [`10%`], `3,000` Images transforms/mo, `2 GB` R2 [`20%`], `100k` Class A, `1M` Class B) leave full headroom for `UNI-Metadata-Sync` and companion services.
3. Set secrets via Cloudflare Dashboard or `cf workers secrets update` (`>= 32` random bytes recommended):
   - `ADMIN_TOKEN`, `POSTER_SIGNING_SECRET`
   - Optional fallback keys: `TMDB_API_KEY`, `TVDB_API_KEY`, `MDBLIST_API_KEY`, `FANART_API_KEY`
   - Optional lock: `REQUIRE_SIGNED_PUBLIC_URLS="true"`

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
- **Known Limitations:** Live Cloudflare staging (`Cf-Cache-Status: HIT` & `.draw()` billing units) and USB 5G phone tests are pending authorized staging deployment; Cloudflare production `IMAGES.text()` requires a hosted `font` URL (gracefully degrades if omitted).
