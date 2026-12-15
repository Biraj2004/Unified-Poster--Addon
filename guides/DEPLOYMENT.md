# Deployment Guide

## GitHub Pages Deployment (Static Config UI)

- The static configuration UI lives in `docs/` (`docs/index.html`, `docs/.nojekyll`, relative `./styles/app.css` and `./scripts/app.js`).
- In GitHub repository **Settings -> Pages**, choose **Deploy from a branch -> `main` -> `/docs`**.
- When opened on `https://<user>.github.io/<repo>/`, users can generate public URL templates for any Worker origin or point **Worker Base URL** at their Cloudflare Worker endpoint. (`POST /api/setup` sealing remains same-origin on the Worker.)

## Pre-Deployment Checklist (Shared Free Account Safety)

Before deploying the Worker to Cloudflare across your 5-service ecosystem:

1. Verify account headroom alongside `UNI-Metadata-Sync` and companion Workers (Free allowance: 100k req/day, 5,000 Images transforms/month, 10 GB R2).
2. Confirm `ALLOW_PAID_SERVICES` remains `"false"` and project ceilings in `cloudflare.config.ts` stay at conservative defaults (`MAX_DAILY_WORKER_REQUESTS=10000` [10%], `MAX_MONTHLY_IMAGE_TRANSFORMS=3000`, `MAX_R2_STORAGE_BYTES=2000000000` [20%]).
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
