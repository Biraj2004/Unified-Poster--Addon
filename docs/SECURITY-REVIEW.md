# Security Review Summary

An independent security and integration audit was executed in Stage 11 (`Security & Integration Reviewer`) followed by targeted fixes and regression tests (`tests/regression/stage11-audit-fixes.test.ts`).

| Control Area | Initial Finding | Remediated Control & File |
|---|---|---|
| **SSRF & Open Redirect via `?fb=`** | Unauthenticated `?fb=` bypassed CDN allowlist for fetches & `302` redirects. | Enforced `TRUSTED_ARTWORK_HOSTS` allowlist in both `src/artwork/resolve.ts` and `src/artwork/fallback.ts` plus existing `redirect: "manual"` and private-IP/HTTPS checks in `src/shared/http.ts`. |
| **Cross-Tenant TVDB Bearer Token Leak** | Module-level `cachedToken` shared one JWT across all API keys in the isolate. | Replaced with SHA-256 key-digested `tokenCacheByKeyDigest` & `loginInflightByKeyDigest` maps (`src/providers/tvdb.ts`). |
| **HMAC Signed URL Parameter Coverage** | `verifyArtworkSignature` skipped `routePath`, `preset`, `fmt`, `q`, `lp`, `mw`, `tw`, `rdm`, `psa`, `apa`, `episode`, `still`, `fill`, `ep_rating`. | Extended `canonicalSignedParams` and `verifyArtworkSignature` (`src/security/signing.ts`) to bind route path and all render/rating/thumbnail parameters, and always check `sig` even when `up1.` is also present (`src/app.ts`). |
| **Tenant Cache & Header Isolation** | `up1.` routes needed private cache headers; `HEAD` responses wrote empty bodies to `caches.default`. | `up1.` responses emit `Cache-Control: private` and bypass `ArtworkCacheTier` and `caches.default`; `HEAD` never populates edge cache (`src/routes/artwork.ts`, `src/routes/logo.ts`, `src/routes/thumbnail.ts`, `src/index.ts`). |
| **Credential Redaction & Response Headers** | Redaction regex omitted `Access_Token`/`Authorization`/`Password`/`Bearer` and `/up1.*`; JSON routes lacked `nosniff`. | Extended `CREDENTIAL_PARAM_NAMES`, `redactUrlSecrets`, and `sanitizeLogValue` (`src/shared/http.ts`, `src/shared/logging.ts`), cleared secret inputs in UI after sealing (`public/scripts/app.js`), and added `x-content-type-options: nosniff` on `/api/diagnostics` & `/api/setup` (`src/app.ts`). |
| **Rate Limiting & Admin Endpoints** | Verified fail-closed behavior. | `PUBLIC_ARTWORK_LIMIT` binding active; `/api/diagnostics` and `/poc/render` require constant-time `ADMIN_TOKEN`; `cloudflare.config.ts` disables telemetry observability; `public/_headers` sets strict `'self'` CSP. |

## Residual Operational Security Rules

1. Provision `ADMIN_TOKEN` and `POSTER_SIGNING_SECRET` with >= 32 random bytes per environment.
2. Enable `REQUIRE_SIGNED_PUBLIC_URLS="true"` in `cloudflare.config.ts` / secrets if only signed URLs or `up1.` tokens should access server provider keys.
3. Never commit `.dev.vars`, `.env`, or `catalog_configs*.pdf` (enforced in `.gitignore` and `.github/workflows/ci.yml`).
