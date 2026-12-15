# Stage 0 — Source Code, Platform & Dataset Research

**Audit date:** 2026-12-16  
**Scope:** Engineering audit of reference implementations, client contracts, anime mapping datasets, and Cloudflare Free-tier platform documentation prior to building UnifiedPoster.

---

## 1. Pinned Reference Revisions

| Repository | Branch | Pinned Commit SHA | License | Access Date |
|---|---|---|---|---|
| `Biraj2004/UNI-Metadata-Sync` | `main` | `d2d8e07d1efa6b2aaec877e6817170911361be33` | AGPL-3.0-or-later | 2026-12-16 |
| `UmbraProjects/PostersPlus` | `dev` | `86fc1e8e8e29d566df7eb1d16e421e09500e7003` | AGPL-3.0 | 2026-12-16 |
| `Eful97/Pictorium` | `master` | `e411f52ea757b8c0f2a40d78dfc4342c28ff3998` | AGPL-3.0 + Section 7(b) `NOTICE` | 2026-12-16 |
| `NuvioMedia/NuvioMobile` | `cmp-rewrite` | `ad952c8aa101f850ea2b9aaaa21407067e595235` | GPL-3.0 | 2026-12-16 |
| `Biraj2004/nuvio-web-enhanced` | `main` | `650ef0fd17e206abbe875ea63d4d3752d5626092` | Project repository | 2026-12-16 |
| `cedya77/aiometadata` | `dev` | `f321aa76b06b442d2882a634afbed93294d74df3` | AGPL-3.0 / FSL-1.1-ALv2 | 2026-12-16 |
| `atharvkharbade/anisync-addon` | `main` | `d9c3275e19a7750217f8fb49b387a5ed270774c1` | MIT | 2026-12-16 |
| `Stremio/stremio-addon-sdk` | `master` | `7df8b5c0b65e6c475ea053a392543bd36887bcb7` | MIT | 2026-12-16 |
| `Kometa-Team/Anime-IDs` | `master` | `ca5b557f89906f46aa2a87054ad4f5a3257b6d4a` | MIT | 2026-12-16 |
| `Fribb/anime-lists` | `master` | `e16607d1ebd757222d8368ff7b91bbfb4c03945a` | No root `LICENSE` (`NONE`) | 2026-12-16 |
| `Anime-Lists/anime-lists` | `master` | `1923512762886da335e2ca39adfa19e624f76a5e` | No root `LICENSE` (`NONE`) | 2026-12-16 |
| `Manami-project/anime-offline-database` | `master` | `96da26358c8e599a9c076818aee247c68cb69401` | ODbL-1.0 / DbCL-1.0 | 2026-12-16 |

---

## 2. Cloudflare Platform Verification (Official Docs Accessed 2026-12-16)

All limits and APIs below were verified directly against `developers.cloudflare.com`:

### 2.1 Workers Free Limits (`workers/platform/limits/`, updated Nov 25, 2026)
- **Requests:** 100,000/day account-wide (Error `1027` returned before Worker executes if exhausted).
- **CPU time:** **10 ms/HTTP request** on Free (waiting on `fetch()` or R2 I/O does not count toward CPU time; consistent overruns trigger Error `1102`).
- **Memory:** 128 MB per isolate (shared across concurrent requests in that isolate).
- **Subrequests:** 50/request (max 6 simultaneous outgoing connections per request).
- **Bundle size:** 64 MiB uncompressed; startup limit 1 second.
- **Static Assets:** Up to 20,000 files per version, 25 MiB per file.
- **CLI & Config:** Official Cloudflare CLI `cf` (`1.0.0-rc.7` verified locally) with `cloudflare.config.ts` (`@cloudflare/config`), `compatibilityDate: "2026-12-15"` or `"2026-11-23"`.

### 2.2 Cloudflare Images Binding (`images/pricing/` & `images/optimization/binding/`, updated Dec 8, 2026)
- **Free plan allowance:** **5,000 unique transformations/calendar month** across the account.
  - Exceeding 5,000 returns error **`9422`** on new transformations; already-cached entries keep serving. No automatic billing overages on Free plan.
  - **Billing unit:** Each unique combination of source image + optimization parameters counts as 1 unique transformation/month. Repeat requests with the same parameters in the same month count once. Format and quality variations do not multiply unique transformation count.
  - `.info(stream)` is **free** (not billed as a transformation).
- **Capabilities verified in docs:**
  - `.input(stream)` accepts up to **20 MB** from `fetch()`, R2, or request body.
  - `.transform({ width, height, fit, gravity, blur, rotate, ... })` supports resize, crop, WebP/JPEG/AVIF/PNG output.
  - `.draw(imageOrText, { top, left, bottom, right, opacity, composite })` supports layering multiple image overlays (e.g., transparent logos, pre-rendered badges/gradients) and text overlays (`.text(content, { font: { url }, color, size })` up to 1,000 chars and 4096×4096 px).
  - **Key constraint:** Does *not* replicate Python Pillow/Cairo/Skia arbitrary vector drawing, custom pixel-by-pixel alpha numpy scans, or ONNX PP-OCR text detection inside the 10 ms Free Worker CPU budget. Must be verified in Stage 1 PoC against `cf dev` / Workers runtime.

### 2.3 Cloudflare R2 (`r2/pricing/` & `r2/api/workers/workers-api-reference/`, updated Dec 8, 2026)
- **Free tier (Standard storage only):** 10 GB-month storage, **1 million Class A** writes/list operations/month, **10 million Class B** reads/heads/month, **free egress**.
- Note: Standard storage pricing adjusts from `$0.015` to `$0.0185 / GB-month` on Jan 1, 2027 (above free tier).
- `put()` requires known length (`ArrayBuffer`, `Uint8Array`, `string`, or `FixedLengthStream`); unknown-length `ReadableStream` throws `TypeError`.

### 2.4 Workers Caching (`workers/cache/` & `workers/cache/cache-keys/` & `limitations/`, updated Nov 28 – Dec 15, 2026)
- `cache: { enabled: true }` in `cloudflare.config.ts` places Cloudflare's **tiered edge cache** (lower tier per PoP + shared upper tier + automatic request collapsing) **in front of** the Worker entrypoint. Cache hits return directly from edge without executing the Worker.
- **Per-entrypoint split (`exports`):** Supported in `cf/config` via `exports.worker({ cache: { enabled: true } })` while keeping `default` gateway `cache: { enabled: false }` (verified in `Pictorium/wrangler.jsonc` and `@cloudflare/config` types). This prevents unauthenticated cache collapse across private credentials/headers.
- **Cross-version cache:** `crossVersionCache` (or `cross_version_cache`) allows cache survival across compatible deployments rather than cold-resetting on every deploy.
- **Caveat:** Local Vitest / `workerd` does **not** exercise Workers Caching (`limitations/`); must be tested on deployed preview or mocked cleanly in unit tests. `caches.default` (Cache API) is PoP-local, ignores `stale-while-revalidate`, and does not collapse concurrent misses.

### 2.5 SQLite-backed Durable Objects (`durable-objects/platform/pricing/`, updated Dec 11, 2026)
- Available on **Workers Free** (SQLite storage backend only): 100,000 requests/day, 13,000 GB-s/day, 5 million row reads/day, 100,000 row writes/day, 5 GB storage.
- Useful **only if** atomic cross-isolate quota accounting or render-lease coordination is needed without touching R2 on every request. Ordinary cache hits must never invoke a Durable Object.

---

## 3. Audit of Reference Projects

### 3.1 UnifiedMeta (`Biraj2004/UNI-Metadata-Sync`, `src/poster.ts`, `src/enrichment.ts`, `src/anime-recovery.ts`)
- **Signed `/poster` contract (`src/poster.ts`):**
  - Canonical HMAC-SHA-256 (`16`-byte truncated base64url `sig`) over sorted fields: `id`, `type`, `shape`, `tmdb_id`, `imdb_id`, `fb`, `v`.
  - Strips credential query params (`tmdb_key`, `mdblist_key`, `api_key`, `token`, etc.) from emitted URLs and template digests.
  - Timeout budget: **4,500 ms** (`posterFetchBudgetMs`), max body **4 MiB**, `redirect: "manual"` (fail-closed on 3xx).
  - Raster header magic-byte check (`webp`, `jpeg`, `png`, `gif`, `avif`; explicitly rejects `image/svg+xml`).
  - Rejects known Posters+ `"Unknown Title"` placeholder SHA-256 digests (`c0306e06...` portrait, `775e725d...` landscape) and redirects (`302`) to sanitized `fb` backup poster (`1 h` edge cache on permanent failure/placeholder; `private, no-store` on transient `5xx`/`429`/timeout).
- **Identity & Anime scope (`src/enrichment.ts`, `src/anime-recovery.ts`):**
  - `isSameTitleScope()` blocks collapsing `tvdbSeason > 1` split-cours onto parent IMDb/TMDB metadata and requires start-year or 14-day Ep-1 air-date alignment.
  - Preserves native `kitsu:<id>:<ep>` video IDs and `[Filler]` tags across routes.
- **Measured mobile bottlenecks (`docs/COMPATIBILITY-REPORT.md`):**
  - On physical Airtel 5G & simulated `256 Kbps / 700 ms` link, raw Kitsu `original` images (`195 KB – 5.10 MB`) timed out (`1/6` ok), and TVDB covers (`441–462 KB`) took `14.6–15.5 s`, whereas compact WebP posters (`50–87 KB`) completed `6/6` and `8/8`.
  - Direct `postersplus.slokker.cc` returns `CF-Cache-Status: DYNAMIC` (`315–480 ms` warm TTFB, `~2.46 s` cold), making uncached mobile loads slower than direct TMDB/Kitsu CDNs (`122 ms` vs `361 ms` median on Airtel 5G). UnifiedPoster must eliminate that origin latency via Workers Caching + R2 + compact WebP output!

### 3.2 Posters+ (`UmbraProjects/PostersPlus`)
- **Logo Language Priority (`tmdb.py:1808`, `logo_language_steps`):**
  - Parses comma-separated priority tokens: `native_if_original`, `native`, `english`, `original`, `custom`, `null`/`neutral`, `art`, `text`.
  - `native_if_original`: tries `logo_language` only when `logo_language === original_language`.
  - Stops before `text` — omitting `text` intentionally leaves genuinely textless artwork clean rather than stamping fallback text!
  - Evaluates `en` + Metahub fallback under `english`.
- **Optical Logo Fitting (`tmdb.py:4565-4625`, `optical_fit`):**
  - Alpha threshold `LOGO_SOLID_ALPHA = 128` ignores faint glows/anti-aliasing.
  - Computes solid ink mass `mass`, tight ink bbox `(left, top, right, bottom)`, and center of ink mass `(cx, cy)`.
  - Optical size = `(mass * ink_w * ink_h)^0.25`; target = `0.589 * sqrt(max_w * max_h)`.
  - Stacked logos (`ink_w < 1.2 * ink_h`) get `1.35x` height cap allowance (`LOGO_STACKED_HEIGHT`).
  - Centers ink mass `(cx, cy)` horizontally (clamped by `0.04 * width` edge margin) and anchors lowest ink row `bottom` to `height - height * bottom_ratio - 1` when `logo_bottom_anchor` (`lba=1`) is true.
- **Anime IDs & Season Handling (`anime.py`, `anime_ids.py`, `anime_resolve.py`, `anime_season.py`):**
  - Uses AniList & Kitsu natively for artwork, genres, status, and ratings.
  - `anime_ids.py` maps `kitsu`/`anilist` -> `tmdb_tv`/`tmdb_movie`/`imdb_id`/`season`/`episode_offset`.
  - `anime_resolve.py` follows AniList `PREQUEL` relations (up to 4 hops) for brand-new seasons not yet in static lists, then falls back to strict exact-title + Animation-genre + ±1 year TMDB search.
  - `anime_season.py` uses Kitsu cover (if `cut_height >= 0.8 * landscape_height` and text-free) or TMDB first-episode still for later seasons/cours so Season 2+ landscape posters don't stay stuck on Season 1 art.
- **Weighted Ratings (`config.py:1122`, `ratings.py:1207`):**
  - Normalizes every source to `0–100`: `imdb` `(v/10)*100`, `letterboxd` `(v/5)*100`, `metacriticuser` `(v/10)*100`, `rogerebert` `(v/4)*100`, `myanimelist` `(v/10)*100`, `trakt`/`tomatoes`/`popcorn`/`metacritic`/`tmdb`/`anilist`/`kitsu` as `0–100`.
  - Renormalizes weights strictly over *present* non-zero sources; missing sources are excluded (never treated as 0).
- **Owner Baseline Posters+ Config Audit (`catalog_configs_2026_updated(1).pdf` ref parameters):**
  - `pc=stremio_tv_nuvio` -> Client profile preset (`0,0` extra padding).
  - `tg=off`, `bgr=off` -> Top and bottom gradients disabled by default on portrait.
  - `sm=hidden`, `_sm=sash` -> Portrait sash hidden; landscape info badge shown (`sash` mode).
  - `bp=top_left` -> Landscape badge top-left.
  - `fti=1` -> Fallback to IMDb score when weighted sources unavailable.
  - `mw=lb:.99,tk:.01` -> Movie weights: 99% Letterboxd, 1% Trakt (renormalized if one missing).
  - `tw=tk:.8,rt:.2` -> TV weights: 80% Trakt, 20% Rotten Tomatoes.
  - `rdm=0` -> Portrait rating display mode `0` (ratings hidden on portrait, clean cover).
  - `uoa=1` -> `use_original_art=1` (prefer original language/poster art when appropriate).
  - `psa=tvdb`, `apa=tvdb` -> Prefer TVDB for anime posters and anime provider source alignment.
  - `lp=native_if_original,native,english,original` -> Logo language waterfall without `text` fallback.
  - `fbs=photoreal` -> Photoreal genre canvas fallback when no art exists.
  - `lmwr=0.76`, `lmhr=0.22`, `lbr=0.07`, `lba=1`, `lsh=soft`, `lfit=optical` -> Optical logo fit (`76%` max width, `22%` max height, `7%` bottom ratio, bottom-anchored, soft shadow).
  - `cg=0`, `afs=0`, `ol=en`, `bdm=0` -> No cinema greyscale, no anime foreign sash, English UI/label language, graphic badges off.

### 3.3 Pictorium (`Eful97/Pictorium`)
- **Two-entrypoint Workers Caching (`scripts/cloudflare-poster-worker.mjs`, `wrangler.jsonc`):**
  - Uncached gateway (`default`) validates params/auth, strips internal params, computes deterministic `cf.cacheKey` digest, and forwards eligible requests via `ctx.exports.PosterCacheTier.fetch(...)`.
  - Directly adaptable to UnifiedPoster's signed/public split!
- **Anime Mapping Safety (`src/lib/anime-id-map.ts`):**
  - Explicitly distinguishes `"movie"` vs `"tv"` TMDB IDs (since TMDB namespaces overlap!), returns `"ambiguous"` instead of first-pick when multiple TMDB targets conflict, and returns *all* matches on reverse lookup (`findByTmdb`/`findByImdb`).
- **Logo Sizing & Layout Anchors (`src/lib/logo-selection.ts`, `src/lib/logo-layout.ts`):**
  - Sublinear aspect scale formula `min(round(37.5 * (w / h)^(2/3)), 75)` differentiates wide wordmarks from square logos without saturating at 2:1.
  - 9-anchor placement grid (`tl tc tr ml mc mr bl bc br`) + `auto` with explicit padding & landscape caps (`40%` width, `24%` height).
- **Episode Thumbnails & Filler Classification (`src/lib/episode-stills.ts`, `src/lib/anime-filler.ts`):**
  - Strict sanitization of still paths (`/segment.jpg` or allowlisted `artworks.thetvdb.com`), explicit fail-closed filler codes (`manga`, `anime`, `filler`, `mixed`, `recap`, `lightnovel`, `manhwa`), no guessing outside verified episode windows.

### 3.4 Client Contracts (`NuvioMobile`, `NuvioWebEnhanced`, `Stremio`)
- **Placeholder Support (`CustomPosterUrlResolver.kt`):**
  - Nuvio Mobile & AIOMetadata support `{id}`, `{id_type}`, `{typed_id}`, `{type}`, `{shape}`, `{imdb_id}`, `{tmdb_id}`, `{tvdb_id}`, `{kitsu_id}`, `{anilist_id}`, `{mal_id}`, `{anidb_id}`, optional `{...?}` suffixes, and pipe `{imdb_id|kitsu_id}` lists.
  - `shape` values: `"poster"`, `"landscape"`, `"square"`. Returning HTTP `400` or `404` on `shape=square` (or missing required ID) triggers Nuvio's `CustomPosterFallbackInterceptor` to keep native addon art cleanly.
- **Image Formats & Caching (`NuvioApplication.kt`, `NuvioWebEnhanced`):**
  - Nuvio Mobile uses Coil 3 (`OkHttp` + `CacheControlCacheStrategy()`) — supports **WebP**, **JPEG**, **PNG**, **GIF**, **SVG** (`SvgDecoder`), and respects HTTP `Cache-Control` headers.
  - Nuvio Web Enhanced renders `<img referrerPolicy="no-referrer" loading="lazy" decoding="async">` across `aspect-2/3` (poster), `aspect-video` / `1.77:1` (landscape/episode thumbnail), and `max-h-16 max-w-48 object-contain` (transparent detail logos).

---

## 4. Mapping Dataset Evaluation

| Dataset | Coverage & Granularity | Freshness | License | Suitability Verdict |
|---|---|---|---|---|
| `Kometa-Team/Anime-IDs` | 17,153 AniDB entries -> `mal_id`, `anilist_id`, `tvdb_id`, `tvdb_season`, `tvdb_epoffset`, `imdb_id`, `tmdb_movie_id`, `tmdb_show_id`. Lacks `kitsu_id`. `1.71 MB` JSON. | Daily automated updates (Dec 13, 2026) | **MIT** | **Permitted & useful** for AniList/MAL -> TVDB season/offset & TMDB verification, paired with Kitsu API for `kitsu_id`. |
| `Fribb/anime-lists` | 40,072 entries including `kitsu_id` + `season: { tvdb, tmdb }`. `5.91 MB` mini JSON. | Active (Dec 15, 2026) | **None** (no `LICENSE` file) | **Do not bundle verbatim** without license clearance. Note caveat: maps later cours like Bleach TYBW `kitsu:43078` onto parent `tt0434665`/`tmdb:30984` (`season.tmdb: 2`), which requires explicit season-scope guarding! |
| `Anime-Lists/anime-lists` | XML mapping AniDB -> TVDB season, default offset, and explicit episode exceptions. | Active (Dec 4, 2026) | **None** (no `LICENSE` file) | **Reference semantics only**; do not redistribute raw dataset without license permission. |
| `Manami-project/anime-offline-database` | Title-level cross-links (`MAL`, `AniList`, `Kitsu`, `AniDB`) + format/episodes/year. No TVDB/TMDB/IMDb, no episode offsets. | Jul 2026 | **ODbL-1.0 / DbCL-1.0** | **Exclude from Worker bundle** (share-alike obligations + lacks TMDB/TVDB/episode offsets). |
| **Live APIs** (Kitsu `/mappings`, AniList GraphQL, TMDB `/find` & `/tv/{id}`, TVDB v4 `/search/remoteid`, AniZip fallback) | Authoritative current data, Kitsu->TVDB season/series mappings, AniList relations. | Real-time | API ToS | **Primary resolution path** (cached in R2 with bounded TTLs), supplemented by MIT-licensed `Kometa-Team/Anime-IDs` shards/index. |
