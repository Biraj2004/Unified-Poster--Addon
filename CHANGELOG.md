# Changelog

## 0.1.0 (2026-12-16) — Release Candidate (Verified Local & Mocked)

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
