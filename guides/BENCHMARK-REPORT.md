# Benchmark Report

**Measurement date:** 2026-12-16  
**Environment:** Local `cf dev` (`workerd` on `127.0.0.1:8788`), uncached synthetic RGBA PNG fixtures through `env.IMAGES` binding.  
**Raw dataset:** [`benchmarks/results/local-workerd-benchmark.json`](../benchmarks/results/local-workerd-benchmark.json)

> **Scope note:** These numbers measure local `workerd` Images binding execution without external provider HTTP latency, Cloudflare tiered edge caching (`Workers Caching`), or mobile radio transit. Live edge/R2/mobile 5G/256 Kbps benchmarks require authorized staging deployment and physical-device runs.

---

## 1. Bundle & Resource Footprint

- **Worker bundle:** Verified via `npm run build` / `npm run verify:resources` (within Cloudflare Workers Free `64 MiB` limit).
- **Static assets (`docs/`, served by both Cloudflare Workers Static Assets & GitHub Pages):** `13` files (`index.html`, `styles/app.css`, `scripts/app.js`, `_headers`, `.nojekyll`, `logo.svg`, `favicon.svg`, `logo.png`, `apple-touch-icon.png`, `og-image.png`, `site.webmanifest`, etc.).

## 2. Local `workerd` Rendering Latency (Uncached `env.IMAGES`, Measured 2026-12-15T22:07:41Z)

| Shape & Preset | Runs | Success Rate | Output Dimensions | Est. Transforms | p50 Latency | p95 Latency |
|---|---:|---:|---|---:|---:|---:|
| Portrait Compact (`webp`) | 5 | 100% | `300x450` | 4 | `51.44 ms` | `268.14 ms` (cold init) |
| Portrait Standard (`webp`) | 5 | 100% | `500x750` | 4 | `72.36 ms` | `85.25 ms` |
| Landscape Compact (`webp`) | 5 | 100% | `320x180` | 4 | `29.64 ms` | `30.88 ms` |
| Landscape Standard (`webp`) | 5 | 100% | `640x360` | 4 | `49.00 ms` | `55.16 ms` |
| Standalone Logo (`png`) | 5 | 100% | `160x64` | 1 | `17.00 ms` | `21.41 ms` |
| Standalone Logo (`webp`) | 5 | 100% | `160x64` | 1 | `17.80 ms` | `22.50 ms` |

## 3. Local Concurrent Catalog Bursts (`portrait_compact_webp`)

| Batch Size | Success Count | Wall Time | p50 Latency | p95 Latency |
|---:|---:|---:|---:|---:|
| 1 | 1 / 1 | `39.58 ms` | `39.50 ms` | `39.50 ms` |
| 6 | 6 / 6 | `120.48 ms` | `112.89 ms` | `119.85 ms` |
| 12 | 12 / 12 | `249.14 ms` | `228.36 ms` | `248.39 ms` |
| 24 | 24 / 24 | `469.20 ms` | `440.88 ms` | `460.54 ms` |

## 4. Reference Comparison Baselines (From UnifiedMeta `0.6.0`)

Measured earlier on physical Airtel 5G & simulated `700 ms / 256 Kbps down / 96 Kbps up` (`UNI-Metadata-Sync/docs/COMPATIBILITY-REPORT.md`):
- **Default Provider CDNs (Airtel 5G):** Warm TTFB median `122 ms`, decode `158 ms`, size `53–474 KB`.
- **Direct Posters+ (`CF-Cache-Status: DYNAMIC`):** Warm TTFB median `361 ms`, decode `461 ms`, size `65–128 KB`.
- **UnifiedMeta Edge-Cached `/poster` (`caches.default`):** Warm unthrottled median `39–72 ms`; rescued slow-mobile Kitsu anime (`6/6` vs `1/6` on `195 KB–5.10 MB` raw Kitsu PNGs).

## 5. Live Real-Artwork Local `workerd` Spot Checks (`cf dev`, Renderer `r2`)

Executed live against `http://127.0.0.1:8788/poster` (TMDB + Fanart.tv + Kitsu + AniList, compact WebP preset):

| Title & Identity | Cold Upstream + Render | Warm `EDGE_HIT` | Conditional `ETag` | Output Size | Selection & Logo |
|---|---:|---:|---|---|---|
| *Inception (2010)* (`tmdb:27205`, Portrait) | — (`EDGE_HIT` `138 ms`) | `19 ms` | `304 EDGE_HIT_304` | `24.9 KB` | `tmdb` · `apply_logo` |
| *Inception (2010)* (`tmdb:27205`, Landscape) | `2,042 ms` (`MISS`) | `14 ms` | `304 EDGE_HIT_304` | `12.6 KB` | `tmdb` · `apply_logo` |
| *Bleach (2004)* (`kitsu:244`, Portrait) | `1,325 ms` (`MISS`) | `17 ms` | `304 EDGE_HIT_304` | `20.6 KB` | `tmdb` · `apply_logo` |
| *Bleach: TYBW* (`kitsu:43078`, Portrait) | `1,231 ms` (`MISS`) | `12 ms` | `304 EDGE_HIT_304` | `22.1 KB` | `tmdb` S2 · `apply_logo` |
| *Cowboy Bebop* (`kitsu:1`, Dynamic Bridge) | `1,471 ms` (`MISS`) | `22 ms` | `304 EDGE_HIT_304` | `12.4 KB` | `tmdb` · `apply_logo` |
| *Demon Slayer: Mugen Train* (`kitsu:42586`) | `1,120 ms` (`MISS`) | `14 ms` | `304 EDGE_HIT_304` | `33.0 KB` | `tmdb` · `apply_logo` |

*(Note: Miniflare's local `cf dev` simulator skips `imageIndex !== 0` overlay `.draw()` layers locally while verifying all headers, transform counts, sizes, and cache transitions; live multi-layer overlay compositing executes on deployed Cloudflare Workers `env.IMAGES`.)*

## 6. Pending Live Staging & USB 5G Device Measurements

1. End-to-end Workers Caching (`ArtworkCacheTier` `Cf-Cache-Status: HIT`) & R2 L2 hit timings across `100–200` real titles.
2. Live Cloudflare dashboard verification of whether chained `.draw()` operations count as `1` or `1 + N` billed unique transformations.
3. Physical Airtel 5G / Jio 5G / `256 Kbps` USB mobile browser & Nuvio Android `1.0.1` catalog-row comparisons against Direct Posters+ and Pictorium.
