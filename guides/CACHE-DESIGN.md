# Cache Design & Quota Protection

## Multi-Layer Caching Flow

```text
GET/HEAD request
   │
   ├─► Public shareable request? (/poster, /artwork, /logo, /thumbnail without up1./sig/auth)
   │     └─► L1A ArtworkCacheTier WorkerEntrypoint (canonical sorted query URL)
   │
   ├─► L1B Edge Cache API (`caches.default`, skipped for tenantScope & HEAD)
   │
   ├─► L2 R2 Persistent Cache (`ARTWORK_BUCKET`, zero-copy `ReadableStream` on GET, `bucket.head` on HEAD)
   │     └─► Freshness policy check (`shouldSkipRegeneration`)
   │
   ├─► Quota Admission (`evaluateRenderAdmission`: 70% / 85% / 95% / 100%)
   │     └─► Denied -> LKG fallback (when R2 Class B allows) -> Allowlisted 302 fb or 503 JSON
   │
   └─► Single-isolate `coalesceInflight` -> Provider Resolution -> `env.IMAGES` Render -> L2 Write + L1B Put
```

## Key Stability & Tenant Isolation (`src/cache/keys.ts`)

- **Cache Key Inputs:** `RENDERER_COMPAT_VERSION` (`r1`), `MAPPING_SCHEMA_VERSION` (`m1`), `LAYOUT_COMPAT_VERSION` (`l1`), `scopePrefix` (`public` or `t/<tenantDigest.slice(0,16)>`), canonical `identity.titleKey`, `shape`, `preset`, `format`, SHA-256 `profileDigest`, `sourceFingerprint`, `logoFingerprint`, `visibleRating`, and `ratingWeightsSpec` (`mw`/`tw`/`rdm`).
- **LKG Isolation (`lkgKey`):** Partitioned by `scopePrefix`, normalized `titleKey`, `shape`, `preset`, and `outputLanguage` so distinct presets and languages never overwrite one another's fallback image.
- **No LKG Poisoning:** `writeLkg` is enabled **only** when `env.IMAGES` actually produced a validated output AND `simplifyOverlays` degradation is not active. `HEAD` requests never write into `caches.default`. Thumbnails skip duplicate LKG writes because verified episode `stillUrl` redirects are zero-cost.
- **No Secret Leakage:** API keys, raw `up1.` strings, and `sig` parameters are excluded from keys, response headers, and `Cache-Control: public` storage (`tenantScope` sets `Cache-Control: private` and bypasses shared CDN caches).

## Quota Accounting & Freshness Windows (`src/resources/`, `src/cache/refresh.ts`)

### Freshness Tiers (Zero Delay for Upcoming Releases)
- **Upcoming / Current-Year / Unresolved Release Year (`isRecentOrUpcoming`):** `1 h` edge cache (`3,600 s`), `6 h` SWR, `12 h` R2 refresh — ensures newly dropping posters/ratings (e.g., an upcoming film release window) propagate automatically without waiting 30 days.
- **Ongoing Series & Rated Artwork:** `6 h` edge (`21,600 s`), `24 h` SWR, `3 d` R2 refresh.
- **Catalog / Archive Releases:** `24 h` edge (`86,400 s`), `7 d` SWR, `30 d` R2 retention.
- **Negative / Missing Artwork:** `404` cached `60 s`; allowlisted `fb` `302` cached `300 s`. Never stalls Stremio/Nuvio catalog or episode JSON responses.

| Threshold | Tier Name | Behavior |
|---|---|---|
| `< 70%` | `normal` | Full operation within concurrency and per-request timeouts. |
| `70%–84%` | `conserve` | Optional background warming blocked (`allowR2Write: true`). |
| `85%–94%` | `foreground_only` | Previews/warming rejected; optional badges omitted while retaining core title logo. |
| `95%–99%` | `reject_new_transforms` | New `env.IMAGES` transforms denied; serves R2/LKG or allowlisted fallback. |
| `>= 100%` or `degraded` | `cache_only` | Read-only cache/LKG or safe fallback; skips redundant LKG R2 reads if `monthlyR2ClassB >= ceiling`. |

> **Operational Scope Note:** `IsolateResourceTracker` enforces isolate-local bounds without cross-PoP R2 writes or Durable Object overhead on cache hits. Account-level Cloudflare Free limits remain shared with `UNI-Metadata-Sync`.
