# Rollback Guide

## Instant Client Rollback

1. UnifiedPoster is strictly additive/opt-in. In **UnifiedMeta**, **AIOMetadata**, or **Nuvio**, remove or clear the custom poster template URL or switch back to the existing Posters+ template.
2. Existing UnifiedMeta native IDs, catalogs, and metadata caches remain completely untouched.

## Worker Rollback on Cloudflare

1. Roll back to the previous verified Worker version via Cloudflare Dashboard (**Workers & Pages -> unifiedposter -> Deployments -> Rollback**) or redeploy the last verified Git commit (`git checkout <tag-or-sha> && npx cf deploy`).
2. Do **not** purge shared R2 objects unnecessarily unless a broken renderer compatibility version (`RENDERER_COMPAT_VERSION`) was published; bump `RENDERER_COMPAT_VERSION` in `src/config/defaults.ts` instead to isolate caches cleanly.
3. If `POSTER_SIGNING_SECRET` or `ADMIN_TOKEN` is suspected exposed, rotate it immediately in Cloudflare Secrets (existing `up1.` tokens and signed URLs become invalid at once).
