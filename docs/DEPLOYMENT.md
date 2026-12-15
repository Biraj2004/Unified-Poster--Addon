# Deployment Guide

## Pre-Deployment Checklist (Shared Free Account Safety)

Before deploying to Cloudflare:

1. Verify account headroom alongside `UNI-Metadata-Sync` (Free allowance: 100k req/day, 5,000 Images transforms/month, 10 GB R2).
2. Confirm `ALLOW_PAID_SERVICES` remains `"false"` and project ceilings in `cloudflare.config.ts` stay at conservative defaults (`MAX_DAILY_WORKER_REQUESTS=10000`, `MAX_MONTHLY_IMAGE_TRANSFORMS=3000`, `MAX_R2_STORAGE_BYTES=2000000000`).
3. Provision dedicated R2 bucket `unifiedposter-artwork` (do not touch `UNI-Metadata-Sync` buckets or DNS).
4. Set strong production secrets (>= 32 random bytes recommended) via Cloudflare Dashboard or `cf workers secrets update` (never commit secrets):
   - `ADMIN_TOKEN`
   - `POSTER_SIGNING_SECRET`
   - Optional operator fallback keys: `TMDB_API_KEY`, `TVDB_API_KEY`, `MDBLIST_API_KEY`, `FANART_API_KEY`
   - Optional public route lock: set `REQUIRE_SIGNED_PUBLIC_URLS="true"` if unsigned non-`up1.` artwork requests must be rejected.

## Commands

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run deploy:dry-run
# Only when explicitly authorized:
npx cf deploy
```
