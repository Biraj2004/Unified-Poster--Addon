# UnifiedPoster

UnifiedPoster is an independent, Cloudflare-native artwork, transparent title-logo, landscape backdrop, and on-demand episode thumbnail Worker built in strict TypeScript (`src/`), targeting **UnifiedMeta**, **AIOMetadata**, **AniSync**, **Stremio**, **Nuvio Mobile**, **Nuvio Android TV**, and **Nuvio Web**.

## Priorities

1. **Content identity accuracy** — distinguishes native namespaces (`imdb`, `tmdb`, `tvdb`, `kitsu`, `anilist`, `mal`, `anidb`), `movie` vs `series`, `anime_movie` vs `anime_series`, seasons, split cours, specials, OVAs, ONAs, and compilations.
2. **Anime parity** — verified season/cour resolution, TVDB/native artwork preferences, and verified episode canon/filler badges without altering playback IDs or episode numbering.
3. **Cloudflare Free efficiency** — single Worker with Workers Caching entrypoint (`ArtworkCacheTier`), zero-copy R2 persistence streaming, `Cache API` edge layer, and conservative project-level quota admission (`10,000` req/day, `3,000` Images transforms/month, `2 GB` R2 default / `3 GB` ceiling).
4. **Collision-safe logo engine** — `native_if_original,native,english,original` language priority, optical/box fitting, visible-bounds anchoring, subject-safe clamping, contrast scrims, and standalone alpha-preserving `/logo` output.
5. **Security & tenant isolation** — stateless AES-256-GCM sealed `up1.` tokens, HMAC-SHA-256 query signing, SSRF allowlisting (`TRUSTED_ARTWORK_HOSTS`, `redirect: "manual"`), per-API-key TVDB token caches, and strict CSP (`docs/_headers`).

## Quick Start

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run build
npm run deploy:dry-run
npm run verify:resources
```

For local Cloudflare `workerd` development:

```bash
copy .dev.vars.example .dev.vars
npm run dev
```

Static site deployment on **GitHub Pages**: publish directly from the `/docs` directory (`docs/index.html`, `docs/.nojekyll`, zero build step). Cloudflare Worker deployments serve the same `/docs` assets via `cloudflare.config.ts`.

## Guides

- [Architecture](guides/ARCHITECTURE.md)
- [HTTP API & Templates](guides/API.md)
- [Configuration & Posters+ Mapping](guides/CONFIGURATION.md)
- [Anime Parity](guides/ANIME-PARITY.md)
- [Logo Engine](guides/LOGO-ENGINE.md)
- [Cache Design & Quota Protection](guides/CACHE-DESIGN.md)
- [Compatibility Report](guides/COMPATIBILITY-REPORT.md)
- [Benchmark Report](guides/BENCHMARK-REPORT.md)
- [Security Review](guides/SECURITY-REVIEW.md)
- [Known Limitations](guides/KNOWN-LIMITATIONS.md)
- [Local Testing](guides/LOCAL-TESTING.md)
- [Deployment](guides/DEPLOYMENT.md)
- [Rollback](guides/ROLLBACK.md)
- [Handoff](guides/HANDOFF.md)

## License

Licensed under [GNU AGPL-3.0-or-later](LICENSE). See [NOTICE](NOTICE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for upstream attributions.
