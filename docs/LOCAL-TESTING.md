# Local Testing Guide

## Prerequisites

- Node.js 22+ (tested on Node `v24.22.1`)
- npm (`package-lock.json` committed)

## Automated Suites (Mocked / Unit / Contract / Security)

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run build
npm run deploy:dry-run
npm run verify:resources
```

Targeted suites:
- `npm run test:unit`
- `npm run test:integration`
- `npm run test:contracts`
- `npm run test:regression`
- `npm run test:security`
- `npm run test:visual`

## Local Worker Runtime (`cf dev`)

1. Copy `.dev.vars.example` to `.dev.vars` (never commit `.dev.vars`).
2. Set `ADMIN_TOKEN` (and optional `POSTER_SIGNING_SECRET`, `TMDB_API_KEY`, `TVDB_API_KEY`, `MDBLIST_API_KEY`).
3. Start local `workerd`:
   ```bash
   npm run dev
   ```
4. Check `/api/health`:
   ```bash
   curl http://127.0.0.1:8788/api/health
   ```
5. Run local `workerd` PoC benchmark:
   ```bash
   npm run benchmark
   ```

## Distinction of Test Environments

- **Vitest (`npm test`):** Mocked `ImagesBinding`, mocked `R2Bucket`, and mocked `fetchFn`. Does not execute Cloudflare Images binary or Workers Caching.
- **Local `cf dev` / `npm run benchmark`:** Executes real local `workerd` + Miniflare `env.IMAGES` and `env.ARTWORK_BUCKET`, excluding WAN latency and live Workers Caching upper tiers.
- **Staging / Physical Device:** Required before claiming live CDN cache-hit ratios, transformation billing units, or physical 5G timings.
