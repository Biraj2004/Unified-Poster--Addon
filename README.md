# UnifiedPoster

UnifiedPoster is an independent, Cloudflare-native artwork, transparent title-logo, landscape backdrop, and on-demand episode thumbnail Worker built in strict TypeScript (`src/`), targeting **UnifiedMeta**, **AIOMetadata**, **AniSync**, **Stremio**, **Nuvio Mobile**, **Nuvio Android TV**, and **Nuvio Web**.

## Priorities

1. **Content identity accuracy** — distinguishes native namespaces (`imdb`, `tmdb`, `tvdb`, `kitsu`, `anilist`, `mal`, `anidb`), `movie` vs `series`, `anime_movie` vs `anime_series`, seasons, split cours, specials, OVAs, ONAs, and compilations.
2. **Anime parity** — verified season/cour resolution, TVDB/native artwork preferences, and verified episode canon/filler badges without altering playback IDs or episode numbering.
3. **Cloudflare Free efficiency** — single Worker with Workers Caching entrypoint (`ArtworkCacheTier`), zero-copy R2 persistence streaming, `Cache API` edge layer, and conservative project-level quota admission (`10,000` req/day, `3,000` Images transforms/month, `2 GB` R2 default / `3 GB` ceiling).
4. **Collision-safe logo engine** — `native_if_original,native,english,original` language priority, optical/box fitting, visible-bounds anchoring, subject-safe clamping, contrast scrims, and standalone alpha-preserving `/logo` output.
5. **Security & tenant isolation** — stateless AES-256-GCM sealed `up1.` tokens, HMAC-SHA-256 query signing, SSRF allowlisting (`TRUSTED_ARTWORK_HOSTS`, `redirect: "manual"`), per-API-key TVDB token caches, and strict CSP (`public/_headers`).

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

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [HTTP API & Templates](docs/API.md)
- [Configuration & Posters+ Mapping](docs/CONFIGURATION.md)
- [Anime Parity](docs/ANIME-PARITY.md)
- [Logo Engine](docs/LOGO-ENGINE.md)
- [Cache Design & Quota Protection](docs/CACHE-DESIGN.md)
- [Compatibility Report](docs/COMPATIBILITY-REPORT.md)
- [Benchmark Report](docs/BENCHMARK-REPORT.md)
- [Security Review](docs/SECURITY-REVIEW.md)
- [Known Limitations](docs/KNOWN-LIMITATIONS.md)
- [Local Testing](docs/LOCAL-TESTING.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Rollback](docs/ROLLBACK.md)
- [Handoff](docs/HANDOFF.md)

## License

Licensed under [GNU AGPL-3.0-or-later](LICENSE). See [NOTICE](NOTICE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for upstream attributions.
