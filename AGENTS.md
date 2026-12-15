# AGENTS.md — UnifiedPoster

## Project Overview

UnifiedPoster is an independent, Cloudflare-native artwork, transparent logo, and episode thumbnail service written in strict TypeScript (`src/`), targeting Stremio, Nuvio Mobile, Nuvio Android TV, Nuvio Web, AIOMetadata, AniSync, and UnifiedMeta.

## Core Rules

1. **Identity Accuracy First:** Never collapse `season > 1`, split cours, OVAs, ONAs, specials, or compilation movies onto parent series artwork. Never resolve artwork using fuzzy title matching alone.
2. **Cloudflare Free Protection:** Keep all runtime execution within Cloudflare Free allowances (`10,000` req/day default budget, `< 5 ms` p95 Worker CPU, `3,000` monthly Images transforms ceiling, `2 GB` R2 default budget). Never enable paid plans automatically.
3. **Security Hygiene:** Never log or commit API keys, `.dev.vars`, `up1.` tokens, or `catalog_configs*.pdf`. Reject non-HTTPS, private IPs, and HTTP redirects (`redirect: "manual"`).
4. **Separation from UnifiedMeta:** Never modify playback IDs, episode numbering, or UnifiedMeta source files automatically.
5. **Verification:** Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` before every commit.

## Key Commands

```bash
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
npm run deploy:dry-run
npm run verify:resources
npm run benchmark
```
