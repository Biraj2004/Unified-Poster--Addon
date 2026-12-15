# Stage 0 — Implementation Plan (Stages 0–12)

Each stage must pass typechecking, linting, unit/contract/regression tests, build verification, security review, and git commit before advancing.

| Stage | Objective | Key Deliverables & Exit Gate |
|---|---|---|
| **0. Research & Architecture** | Audit UnifiedMeta, Posters+, Pictorium, Nuvio, mapping datasets, and Cloudflare Free docs. | `docs/RESEARCH.md`, `docs/REUSE-MATRIX.md`, `docs/ARCHITECTURE.md`, `docs/RESOURCE-BUDGET.md`, `docs/IMPLEMENTATION-PLAN.md`, `LICENSE`, `NOTICE`, `THIRD-PARTY-NOTICES.md`. |
| **1. Cloudflare-Native PoC** | Verify `cf` tooling, `env.IMAGES` transformations/overlays/text/WebP/transparency, `env.ARTWORK_BUCKET`, and typed config. | Minimal Worker (`src/index.ts`, `cloudflare.config.ts`), `/api/health`, `/poc/render` (authenticated), Vitest suite, `cf build`, local `cf dev` PoC measurement. |
| **2. Identity & Mapping** | Canonical identity model, provider namespaces, MIT `Anime-IDs` + Kitsu/AniList/TMDB/TVDB scope guards. | `src/identity/*`, anime season/cour/OVA/live-action parity & negative collision tests. |
| **3. Artwork Providers** | Bounded TMDB, TVDB v4, Fanart.tv, AniList, Kitsu, MDBList adapters + deterministic ranking & safe fallback. | `src/providers/*`, `src/artwork/*`, mocked outage/429/timeout tests. |
| **4. Logo Engine** | Logo selection, `native_if_original,native,english,original` waterfall, bounds/aspect fitting, collision-safe layout, standalone transparent logo endpoint. | `src/logos/*`, `/logo` route, visual/geometry collision tests across extreme aspect ratios & CJK/RTL scripts. |
| **5. Rendering & Customization** | Cloudflare Images composition (gradients, logos, ratings, season badges), portrait/landscape/thumbnail presets, baseline Posters+ profile parity. | `src/render/*`, `src/enrichment/*`, preset size/byte validation. |
| **6. Caching & Resource Protection** | Two-entrypoint Workers Caching, R2 L2, LKG L3, deterministic keys, single-flight coalescing, 70/85/95/100% quota admission. | `src/cache/*`, `src/resources/*`, concurrency & quota-exhaustion tests. |
| **7. Anime & Episode Parity** | Full anime season/cour/special/movie parity, episode thumbnails, verified canon/filler annotations. | `/thumbnail` route, full regression suite covering all required anime & international cinema cases. |
| **8. Security & Integration** | Signed URLs, AES-256-GCM config sealing, SSRF/redirect guards, rate limits, UnifiedMeta/AIOMetadata/Nuvio URL templates. | `src/security/*`, `src/integrations/*`, SSRF/replay/leakage security test suite. |
| **9. Configuration Editor & Comparison UI** | Lightweight accessible Workers Static Assets config editor + local preview + private owner comparison mode. | `public/*`, `src/routes/configure.ts`, mobile/desktop responsive & keyboard checks. |
| **10. Benchmarking & Optimization** | Measure latency, byte sizes, cache hits, CPU, and transformation counts across mocked/authorized profiles. | `benchmarks/*`, `docs/BENCHMARK-REPORT.md` (strictly separated local/simulated/live results). |
| **11. Independent Final Verification** | Multi-perspective audit (architecture, anime identity, logo readability, performance, security, integration). | `docs/SECURITY-REVIEW.md`, `docs/COMPATIBILITY-REPORT.md`, zero open critical issues. |
| **12. Documentation & Handoff** | Complete user/operator docs, rollback guide, known limitations, and optional UnifiedMeta integration proposal. | `README.md`, `AGENTS.md`, `SECURITY.md`, `PRIVACY.md`, `docs/HANDOFF.md`, `docs/ROLLBACK.md`, etc. |
