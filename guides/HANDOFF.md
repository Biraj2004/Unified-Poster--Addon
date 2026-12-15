# UnifiedPoster — Engineering Handoff

**Date:** 2026-12-16  
**Version:** `0.1.0` (Release Candidate — Verified Locally & Mocked; Pending Authorized Staging Deploy)  
**Author / Owner:** Biraj Sarkar ([AGPL-3.0-or-later](../LICENSE))

---

## 1. Status Overview

UnifiedPoster is implemented across Stages 0–12 as an independent Cloudflare Worker (`src/`) with zero edits made to `UNI-Metadata-Sync`, `NuvioWebEnhanced`, or shared Cloudflare account deployments.

| Stage | Deliverable / Outcome | Verification Status |
|---|---|---|
| **0** | Reference audits (`PostersPlus`, `Pictorium`, `NuvioMobile`, `nuvio-web-enhanced`, `UNI-Metadata-Sync`, anime datasets, Cloudflare Free limits) & design docs | Completed & committed (`guides/RESEARCH.md`, `REUSE-MATRIX.md`, `ARCHITECTURE.md`, `RESOURCE-BUDGET.md`, `IMPLEMENTATION-PLAN.md`) |
| **1–9** | Core Worker, `env.IMAGES` PoC, canonical identity & anime crosswalk, provider adapters, logo engine, weighted ratings & compositor, multi-layer R2/edge cache & quota gates, episode thumbnails, `up1.` AES-256-GCM / HMAC signing, static configuration UI (`docs/`, GitHub Pages compatible) | Implemented & verified |
| **10** | Local `workerd` (`cf dev`) rendering benchmark (`portrait`, `landscape`, `logo`, bursts `1..24`) | Measured (`benchmarks/results/local-workerd-benchmark.json`, `guides/BENCHMARK-REPORT.md`) |
| **11** | Three independent subagent reviews + P0/P1 fixes (TVDB token isolation, `?fb=` SSRF/open-redirect allowlist, full HMAC coverage, Free-tier `ArtworkCacheTier` query canonicalization, streaming R2 reads, `HEAD` cache safety, rated L1-miss fix, Fanart `IMAGES.info()`, `localized_scrim`, `shape=regular`/`wide`/`logo` parity) + GitHub Actions CI | Completed & committed; `52+` unit/regression tests passing |
| **12** | Repository restructured (`docs/` = GitHub Pages web UI, `guides/` = Markdown documentation), upcoming-release freshness tightened (`1 h` edge / `12 h` R2 / `60 s` 404), DVH/zero-CLS/auto-hide scroll-to-top UI polish, 5-service Free-tier allocation model, UnifiedMeta opt-in proposal | Completed |

---

## 2. Latest Verification Evidence (Observed After Final Restructure & Audit Fixes)

- `npm run typecheck`: Passed (`cf workers types && tsc --noEmit`).
- `npm run lint`: Passed (`0` warnings, `0` errors across `66` files).
- `npm test`: **`52/52` passed** across `11` files (`tests/unit`, `tests/integration`, `tests/contracts`, `tests/regression`, `tests/security`, `tests/visual`).
- `npm run build` / `npm run deploy:dry-run`: Worker bundle **`159,492 bytes`** (`155.75 KiB`, `37.63 kB` gzip; dry-run upload `36.55 KiB` gzip), `7` static assets read from `docs/`.
- `npm run verify:resources`: `withinLimit: true`.
- **PoC Live `workerd` (`benchmarks/results/local-workerd-benchmark.json`):**
  - Portrait Compact WebP (`300x450`): `p50 42.07 ms`; Portrait Standard WebP (`500x750`): `p50 68.45 ms`, `p95 69.43 ms`.
  - Landscape Compact WebP (`320x180`): `p50 28.80 ms`; Standard WebP (`640x360`): `p50 50.69 ms`.
  - Standalone Logo PNG/WebP (`160x64`): `p50 17.18 ms` / `16.96 ms`.
  - `24`-request concurrent burst: `24/24` succeeded, wall `387.87 ms`, `p95 385.17 ms`.

### 5-Service Ecosystem Resource Allocation (Cloudflare Free Protection)

| Workspace Service | Hosting Platform | Cloudflare Free Share | Impact on Account Quotas |
|---|---|---|---|
| `UNI-Metadata-Sync` (UnifiedMeta) | Cloudflare Workers Free | Primary metadata/catalog Worker (`~20–40k` req/day peak headroom reserved) | Uses `caches.default`; **0** R2 ops, **0** Images transforms |
| `UnifiedPoster` (this repo) | Cloudflare Workers Free + GitHub Pages (`docs/`) | Capped at `10,000` req/day (`10%`), `2 GB` R2 (`20%`), `100k` Class A (`10%`), `1M` Class B (`10%`), `3,000` Images (`60%` max; 70/85/95/100% gates) | Static config UI offloaded zero-cost to GitHub Pages or Static Assets |
| `NuvioWebEnhanced` | Vercel / Static Web | `0%` Cloudflare account usage | Consumes cached poster URLs via browser cache |
| `Torbox Library Sync Addon` | Vercel Serverless | `0%` Cloudflare account usage | Direct TorBox CDN streaming; `0` Cloudflare calls |
| `nuvio-google-search` | Client Browser Extension (MV3) | `0%` Cloudflare account usage | Runs 100% client-side in Chrome/Firefox |

Remaining Cloudflare Free headroom (`~50k+` req/day, `7–8 GB` R2, `2,000` Images transforms/month) remains untouched for additional companion services.

---

## 3. Comparison vs Posters+ & Pictorium

| Dimension | Posters+ | Pictorium | UnifiedPoster |
|---|---|---|---|
| **Runtime** | Python / Coolify VPS | Node / Sharp / SVG + Worker proxy | Pure Cloudflare Worker + `env.IMAGES` + R2 + Cache API |
| **Anime Season / Cour Accuracy** | Native IDs (`kitsu`/`anilist`/`mal`) + TVDB | Smart season splitting & filler pills | Bidirectional conflict checks (`type`, `anime_live_action`, `tmdb_conflict`, `tvdb_conflict`, `year_conflict`), split-cour `titleKey`, curated crosswalk |
| **Logo Handling** | `optical` fit + `lp` language steps + no text fallback | Auto title placement + season sash | Exact Posters+ `lp` steps + `neutral` fallback, `IMAGES.info()` dimensions for Fanart, `subjectSafeZone` clamping, corner collision fallback, standalone `/logo` |
| **Caching & Shared Quota Safety** | Single-service VPS cache | Sharp render queue + Worker cache | Two-entrypoint `ArtworkCacheTier`, `caches.default`, streaming R2 (`body`), preset-scoped LKG, 70/85/95/100% quota admission |
| **Security & Tenant Isolation** | Shared query params / profiles | Per-instance config | AES-256-GCM `up1.` path tokens, per-key TVDB JWT cache, HMAC query/route signing, `TRUSTED_ARTWORK_HOSTS` SSRF/redirect lock, zero-telemetry CSP |

---

## 4. Proposed Opt-In UnifiedMeta (`UNI-Metadata-Sync`) Integration

Do **not** modify `UNI-Metadata-Sync` until authorized staging tests confirm live cache hits and billing units. When ready, the minimal additive change in `UNI-Metadata-Sync` is:

1. **No schema or playback ID changes:** Keep `id`, `videos`, episode numbers, and `poster.ts` fallback intact.
2. **Optional template swap:** Users configure `UNIFIEDPOSTER_URL_TEMPLATE` (pointing to UnifiedPoster's generated `/up1.<token>/poster?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&shape={shape}`) alongside the existing Posters+ fallback.
3. **Important `redirect: "manual"` detail:** When `UnifiedMeta/src/poster.ts` fetches custom poster URLs with `redirect: "manual"`, **omit `&fb=`** from UnifiedMeta's outbound request so UnifiedPoster returns `404`/`503` rather than `302`, allowing `UNI-Metadata-Sync`'s own verified native artwork fallback to trigger immediately and stay within its ~`4.5 s` timeout (`UnifiedPoster` already enforces an internal `4.2 s` deadline).

---

## 5. Next Authorized Operator Actions

1. Provision dedicated Cloudflare R2 bucket `unifiedposter-artwork` (leaving `UNI-Metadata-Sync` infrastructure untouched).
2. Configure secrets in Cloudflare (`ADMIN_TOKEN`, `POSTER_SIGNING_SECRET`, optional provider keys) via `cf workers secrets update`.
3. Authorize and run `npx cf deploy` to staging, verify live `Cf-Cache-Status` headers, confirm Cloudflare dashboard transformation billing counts for `.draw()` chains, and run live mobile (`Airtel 5G` / `Jio 5G` / `256 Kbps`) + Nuvio Android TV visual verification before switching default production templates off Posters+.
