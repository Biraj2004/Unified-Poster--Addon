# Changelog

## Unreleased — Anime Episode Thumbnail Parity & Multi-Provider Still Resolution

- **Multi-Provider Episode Stills (`/thumbnail` Only):** Added gated `/thumbnail` episode still resolution across TMDB omitted-season / multi-season episode mapping, TVDB `/v4/series/{id}/episodes/official` and `/episodes/absolute` fallback, and Kitsu `/anime/{id}/episodes` (`media.kitsu.io` allowlisted), while keeping `/poster`, `/landscape`, and `/logo` at `0` episode API subrequests.
- **Identity & Sequel Safety Guards:** Guarded Season 2+ sequels, OVAs, ONAs, specials, and entries with prequels from inheriting Season 1 or absolute episode stills; skipped the redundant 3-step TMDB fallback bridge on `/thumbnail` when TVDB/Kitsu already supplies a verified episode still.
- **Opt-In Fallback & Placeholder Hardening:** Extracted shared neutral slate renderer (`src/render/png-fixture.ts`), preserved `404 thumbnail_still_unavailable` as the `/thumbnail` default for upstream failover, added opt-in `?backdrop_fallback=1` / `?fb_backdrop=1` and `?placeholder=1` support on `/thumbnail`, and broadened `PLACEHOLDER_EPISODE_THUMBNAIL` detection (`/missing/`, `missing*.png`, `no_image.*`).
- **Ecosystem Alignment:** Cross-referenced hosted **UnifiedMeta** (`https://uni-metadata-sync.newkid.workers.dev/`), **Dupur Matinee** (`https://dupur-matinee.newkid.workers.dev/`), **NuvioWebEnhanced** (`https://nuvio-web-enhanced-rho.vercel.app/`), and **MidnightIgnite AIOMetadata** across `README.md`, `docs/index.html`, `guides/CONFIGURATION.md`, and `assets/diagrams/ecosystem-flow.svg` (on-demand self-hostable status noted clearly).

## 0.1.0 (2026-12-16) — Initial Production Release Candidate

- **Artwork & Promo Accuracy:** Filtered low-confidence TMDB `"No Language"` promo/announcement banners (`< 3` votes or `< 3.5` avg), fixed `uoa=1` titled-language precedence, smoothed crest/emblem (`1.0:1+`) logo scoring, added direct `tvdb:<id>` -> TMDB lookup, accepted exact-ID animation matches on generic `movie`/`series` requests, added `originalTitle` fallback in anime bridge, and guaranteed non-blank titled poster fallbacks when overlay rendering is unavailable.
- **Parallel Failover & Nuvio Parity:** Added parallel IMDb -> TMDB `/find` + TVDB `/search/remoteid` discovery with GET retry, stripped AIOMetadata placeholder episode thumbnails (`missing_thumbnail`, etc.) in `/thumbnail` matching `NuvioWebEnhanced`, and kept `404` default on total misses for UnifiedMeta/AIOMetadata backup failover alongside opt-in `?placeholder=1` slate PNGs.
- **Zero-Card Cloudflare Deploy & Security Lockdown:** Added card-free Workers Free + Images Free deployment via Cloudflare Dashboard Git builds or `npx cf deploy`, preserved Dashboard `REQUIRE_SIGNED_PUBLIC_URLS` lockdown across deploys, added `ADMIN_TOKEN` `/up1.` preset sealing, and added custom SVG architecture diagrams (`assets/diagrams/`).

### Stage Build History (0.1.0 Foundation)

- **Stage 0:** Audited `UNI-Metadata-Sync`, `PostersPlus`, `Pictorium`, `NuvioMobile`, `nuvio-web-enhanced`, `aiometadata`, `anisync-addon`, `stremio-addon-sdk`, anime crosswalk datasets, and Cloudflare Free limits (`guides/RESEARCH.md`, `guides/REUSE-MATRIX.md`, `guides/ARCHITECTURE.md`, `guides/RESOURCE-BUDGET.md`, `guides/IMPLEMENTATION-PLAN.md`).
- **Stage 1:** Created strict TypeScript Worker (`cf@1.0.0-rc.7`), configuration normalizer, `ADMIN_TOKEN` constant-time auth, and `env.IMAGES` WebP/PNG PoC route (`/poc/render`).
- **Stage 2:** Implemented canonical content identity, namespace parser, `AnimeCrosswalkIndex`, and bidirectional conflict guards (`src/identity/`).
- **Stage 3:** Implemented bounded HTTP adapters for TMDB, TVDB, Fanart.tv, Kitsu, AniList, and MDBList plus deterministic artwork ranking and safe fallbacks (`src/providers/`, `src/artwork/`).
- **Stage 4:** Implemented title-logo validation, language ranking, optical/box bounds fitting, collision-safe layout planner, and standalone `/logo` route (`src/logos/`).
- **Stage 5:** Implemented weighted multi-source ratings, verified episode annotations, preset compression dimensions, and Cloudflare Images compositor (`src/enrichment/`, `src/render/`).
- **Stage 6:** Implemented multi-layer caching (`Edge Cache`, streaming `R2`, `LKG`), single-isolate request coalescing, and conservative 70/85/95/100% quota admission (`src/cache/`, `src/resources/`).
- **Stage 7:** Completed anime season/cour parity, episode thumbnail handler (`/thumbnail`), and unified `/poster` / `/artwork` routing.
- **Stage 8:** Implemented AES-256-GCM `up1.` tenant tokens, HMAC-SHA-256 signed URL verification, SSRF/rate-limit guards, strict `docs/_headers` CSP, and UnifiedMeta/AIOMetadata/Nuvio URL templates.
- **Stage 9:** Built responsive static configuration editor & local preview workspace (`docs/`, GitHub Pages compatible).
- **Stage 10:** Executed local `workerd` PoC benchmarks (`benchmarks/results/local-workerd-benchmark.json`, `guides/BENCHMARK-REPORT.md`).
- **Stage 11:** Conducted 3 independent subagent reviews (Architecture/Performance, Anime/Logo, Security/Integration), fixed all P0/P1 findings (TVDB per-key token isolation, `?fb=` SSRF allowlisting, full HMAC parameter coverage, `ArtworkCacheTier` Free-plan canonical dispatch, streaming R2 reads, `HEAD` cache poisoning fix, crosswalk runtime wiring, AniList fallback, Fanart logo `info()` dimensions, localized scrim rendering, `shape=regular`/`wide`/`logo` parity), added GitHub Actions CI (`.github/workflows/ci.yml`), and verified `52/52` tests across `11` suites.
- **Stage 12:** Finalized operational documentation under `guides/`, relocated static UI to `docs/` for GitHub Pages hosting, tightened upcoming-release freshness (`1h` edge / `12h` R2 / `60s` 404), and added DVH/zero-CLS/auto-hide scroll-to-top UI polish.
