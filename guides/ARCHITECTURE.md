# Stage 0 — System Architecture

## 1. Architectural Style

UnifiedPoster is a **modular monolith** running on a single Cloudflare Worker (`cf/config`), using Workers Static Assets for the configuration UI and static overlay assets, **Cloudflare Images binding (`env.IMAGES`)** for composition/encoding, **Cloudflare R2 (`env.ARTWORK_BUCKET`)** for persistent compressed artwork and last-known-good (LKG) retention, and **Workers Caching** (`ArtworkCacheTier` named entrypoint) for edge caching and request collapsing.

```mermaid
flowchart TD
  Client["Stremio / Nuvio Mobile / Nuvio TV / Nuvio Web / UnifiedMeta"] --> Gateway["Worker Default Entrypoint (Uncached Gateway)"]
  Gateway -->|"1. Validate route, params, HMAC signature / install token"| AuthCheck{"Valid & Safe?"}
  AuthCheck -->|"No"| SafeErr["HTTP 400/403 or Safe 302 Fallback"]
  AuthCheck -->|"Yes"| EdgeTier["ArtworkCacheTier Entrypoint (Workers Caching Enabled)"]
  EdgeTier -->|"L1 Tiered Edge Hit (0ms origin render)"| Client
  EdgeTier -->|"L1 Miss"| R2Check{"L2 R2 Persistent Cache Hit?"}
  R2Check -->|"Yes (fresh)"| ReturnR2["Stream R2 Object + Populate L1"]
  R2Check -->|"Miss / Stale"| Admission["Resource Admission & In-Isolate Coalesce"]
  Admission -->|"Quota >= 95% or Denied"| LKGCheck{"L3 LKG in R2?"}
  LKGCheck -->|"Yes"| ReturnLKG["Serve LKG (short TTL)"]
  LKGCheck -->|"No"| OrigFallback["302 Trusted Original / Safe Error"]
  Admission -->|"Admitted"| Resolve["Canonical Identity + Provider Fanout (Bounded)"]
  Resolve --> Select["Artwork + Logo + Rating Selection & Layout"]
  Select --> Render["Cloudflare Images Binding (.input -> .transform -> .draw -> .output WebP)"]
  Render --> Validate["Verify Raster Magic Bytes, Size & Non-Placeholder"]
  Validate -->|"Valid"| Persist["Write R2 (L2 + LKG) + Return Cacheable Response"]
  Validate -->|"Invalid / Error"| LKGCheck
```

---

## 2. Responsibility Boundaries

| Module Area | Responsibility | Key Invariants |
|---|---|---|
| `src/routes/` | HTTP parsing, `GET/HEAD/OPTIONS`, template routing, health/diagnostics | Reject oversized URLs/headers; never cache error/admin responses publicly. |
| `src/security/` | HMAC-SHA-256 URL signing, AES-256-GCM config tokens, SSRF/host allowlist, magic-byte validation | Never follow upstream redirects (`redirect: "manual"`); strip credentials from logs, keys, and errors. |
| `src/config/` | Schema, defaults, normalization, Posters+ baseline translation | Canonicalize parameter order and strip defaults so cache keys never fragment. |
| `src/identity/` | Canonical `ContentIdentity`, movie/series/anime/season/cour/episode separation | Never collapse `season > 1` or split cours onto Season 1 artwork; fail closed on ambiguity. |
| `src/providers/` | Bounded adapters for TMDB, TVDB v4, Fanart.tv, AniList, Kitsu, MDBList | Strict timeouts (`<= 2.8 s` per call, total cold render `< 4.5 s`), `Retry-After` respect, provider types stay private to adapters. |
| `src/artwork/` | Portrait, landscape, backdrop, and episode thumbnail selection & ranking | Identity correctness outranks provider preference; never crop franchise art to fake a season poster. |
| `src/logos/` | Logo resolution, language waterfall, aspect/bounds fitting, collision-safe placement, standalone PNG/WebP output | Never confuse studio logos with title logos; omit logo or keep original art rather than clipping/overlapping. |
| `src/enrichment/` | Rating normalization (`0–100`), weighted blending, verified episode canon/filler labels | Missing scores excluded (never 0); optional enrichments fail open without breaking artwork. |
| `src/render/` | Cloudflare Images binding pipeline, preset dimensions, static overlay assets | Measure actual transformation units; fallback to passthrough/resize-only when overlays unavailable or budget constrained. |
| `src/cache/` | Deterministic cache keys, Workers Cache tiering, R2 storage, LKG fallback, request coalescing | Keys contain zero secrets/API keys; never overwrite valid R2/LKG with transient errors. |
| `src/resources/` | Conservative transformation/R2/request counters, soft/hard admission thresholds | Zero R2 writes on ordinary cache hits; fail safely toward cache-only/original fallback. |

---

## 3. Caching & Continuity Design

- **L0 (Client):** `Cache-Control: public, max-age=86400, stale-while-revalidate=604800` for public/shareable normalized artwork (or `private, max-age=...` for user-scoped signed routes) + `ETag` (`httpEtag` from R2) for Coil 3 / browser disk cache compatibility.
- **L1 (Workers Caching via `ArtworkCacheTier`):** Automatic PoP + upper-tier cache and concurrent request collapsing. `crossVersionCache: true` prevents deployments from flushing warm artwork; breaking visual changes bump explicit `renderVersion` in the normalized cache key.
- **L2 (R2 Standard):** Stores final compressed WebP (or transparent WebP/PNG for standalone logos) under deterministic SHA-256 keys of `{ identity, shape, preset, sourceFingerprint, logoId, normalizedProfileDigest, renderVersion }`.
- **L3 (Last-Known-Good):** Retained alongside or via versioned L2 metadata so upstream outages or monthly quota exhaustion (`>= 95%`) continue serving verified artwork without poisoning caches.

---

## 4. Separation from UnifiedMeta

UnifiedPoster acts purely as a specialized artwork/logo/thumbnail service. It **never** alters playback IDs, renumbers episodes, or blocks UnifiedMeta JSON catalog/metadata responses. Integration with UnifiedMeta remains opt-in via signed URL templates (`guides/HANDOFF.md` proposal after standalone verification).
