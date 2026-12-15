# Benchmark Report

**Measurement date:** 2026-12-16  
**Environment:** Local `cf dev` (`workerd` on `127.0.0.1:8788`), uncached synthetic RGBA PNG fixtures through `env.IMAGES` binding.  
**Raw dataset:** [`benchmarks/results/local-workerd-benchmark.json`](../benchmarks/results/local-workerd-benchmark.json)

> **Scope note:** These numbers measure local `workerd` Images binding execution without external provider HTTP latency, Cloudflare tiered edge caching (`Workers Caching`), or mobile radio transit. Live edge/R2/mobile 5G/256 Kbps benchmarks require authorized staging deployment and physical-device runs.

---

## 1. Bundle & Resource Footprint

- **Worker bundle (final release):** `166,428 bytes` (`162.53 KiB`, `39.31 kB` gzip; dry-run upload `38.08 KiB` gzip) — `0.25%` of Cloudflare Workers Free `64 MiB` limit.
- **Static assets (`docs/`, served by both Cloudflare Workers Static Assets & GitHub Pages):** `13` files (`index.html`, `styles/app.css`, `scripts/app.js`, `_headers`, `.nojekyll`, `logo.svg`, `favicon.svg`, `logo.png`, `apple-touch-icon.png`, `og-image.png`, `site.webmanifest`, etc.).

## 2. Local `workerd` Rendering Latency (Uncached `env.IMAGES`, Measured 2026-12-15T20:42:56Z)

| Shape & Preset | Runs | Success Rate | Output Dimensions | Est. Transforms | p50 Latency | p95 Latency |
|---|---:|---:|---|---:|---:|---:|
| Portrait Compact (`webp`) | 5 | 100% | `300x450` | 4 | `42.07 ms` | `240.73 ms` (cold init) |
| Portrait Standard (`webp`) | 5 | 100% | `500x750` | 4 | `68.45 ms` | `69.43 ms` |
| Landscape Compact (`webp`) | 5 | 100% | `320x180` | 4 | `28.80 ms` | `29.72 ms` |
| Landscape Standard (`webp`) | 5 | 100% | `640x360` | 4 | `50.69 ms` | `57.50 ms` |
| Standalone Logo (`png`) | 5 | 100% | `160x64` | 1 | `17.18 ms` | `20.68 ms` |
| Standalone Logo (`webp`) | 5 | 100% | `160x64` | 1 | `16.96 ms` | `18.80 ms` |

## 3. Local Concurrent Catalog Bursts (`portrait_compact_webp`)

| Batch Size | Success Count | Wall Time | p50 Latency | p95 Latency |
|---:|---:|---:|---:|---:|
| 1 | 1 / 1 | `40.00 ms` | `39.92 ms` | `39.92 ms` |
| 6 | 6 / 6 | `120.94 ms` | `110.47 ms` | `120.50 ms` |
| 12 | 12 / 12 | `218.16 ms` | `206.20 ms` | `216.78 ms` |
| 24 | 24 / 24 | `387.87 ms` | `373.57 ms` | `385.17 ms` |

## 4. Reference Comparison Baselines (From UnifiedMeta `0.6.0`)

Measured earlier on physical Airtel 5G & simulated `700 ms / 256 Kbps down / 96 Kbps up` (`UNI-Metadata-Sync/docs/COMPATIBILITY-REPORT.md`):
- **Default Provider CDNs (Airtel 5G):** Warm TTFB median `122 ms`, decode `158 ms`, size `53–474 KB`.
- **Direct Posters+ (`CF-Cache-Status: DYNAMIC`):** Warm TTFB median `361 ms`, decode `461 ms`, size `65–128 KB`.
- **UnifiedMeta Edge-Cached `/poster` (`caches.default`):** Warm unthrottled median `39–72 ms`; rescued slow-mobile Kitsu anime (`6/6` vs `1/6` on `195 KB–5.10 MB` raw Kitsu PNGs).

## 5. Live Real-Artwork Local `workerd` Spot Checks (`cf dev`)

Executed live through `http://127.0.0.1:8788` `/api/search` -> `/poster` & `/logo` (`env.IMAGES` compact WebP):
- *Inception (2010)* Portrait: **`27.2 KB`** (`258×388` display container)
- *Inception (2010)* Landscape: **`14.4 KB`**
- *Inception (2010)* Transparent Logo: **`20.9 KB`**
- *Bleach: TYBW* (`kitsu:43078`) Portrait: **`23.7 KB`** (`1,678 ms` cold upstream resolve + `env.IMAGES` render)

## 6. Pending Live Staging & USB 5G Device Measurements

1. End-to-end Workers Caching (`ArtworkCacheTier` `Cf-Cache-Status: HIT`) & R2 L2 hit timings across `100–200` real titles.
2. Live Cloudflare dashboard verification of whether chained `.draw()` operations count as `1` or `1 + N` billed unique transformations.
3. Physical Airtel 5G / Jio 5G / `256 Kbps` USB mobile browser & Nuvio Android `1.0.1` catalog-row comparisons against Direct Posters+ and Pictorium.
