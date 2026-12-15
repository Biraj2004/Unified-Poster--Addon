# Benchmark Report

**Measurement date:** 2026-12-16  
**Environment:** Local `cf dev` (`workerd` on `127.0.0.1:8788`), uncached synthetic RGBA PNG fixtures through `env.IMAGES` binding.  
**Raw dataset:** [`benchmarks/results/local-workerd-benchmark.json`](../benchmarks/results/local-workerd-benchmark.json)

> **Scope note:** These numbers measure local `workerd` Images binding execution without external provider HTTP latency, Cloudflare tiered edge caching (`Workers Caching`), or mobile radio transit. Live edge/R2/mobile 5G/256 Kbps benchmarks require authorized staging deployment and physical-device runs.

---

## 1. Bundle & Resource Footprint

- **Worker bundle:** `132,986 bytes` (`129.87 KiB`, `32.61 KiB` gzip) — `0.2%` of Cloudflare Workers Free `64 MiB` limit.
- **Static assets:** 3 files (`index.html`, `styles/app.css`, `scripts/app.js`, plus `_headers`).

## 2. Local `workerd` Rendering Latency (Uncached `env.IMAGES`)

| Shape & Preset | Runs | Success Rate | Output Dimensions | Est. Transforms | p50 Latency | p95 Latency |
|---|---:|---:|---|---:|---:|---:|
| Portrait Compact (`webp`) | 5 | 100% | `300x450` | 4 | `41.99 ms` | `206.42 ms` (cold init) |
| Portrait Standard (`webp`) | 5 | 100% | `500x750` | 4 | `68.19 ms` | `77.61 ms` |
| Landscape Compact (`webp`) | 5 | 100% | `320x180` | 4 | `29.20 ms` | `30.78 ms` |
| Landscape Standard (`webp`) | 5 | 100% | `640x360` | 4 | `45.14 ms` | `46.22 ms` |
| Standalone Logo (`png`) | 5 | 100% | `160x64` | 1 | `15.06 ms` | `15.86 ms` |
| Standalone Logo (`webp`) | 5 | 100% | `160x64` | 1 | `17.55 ms` | `18.27 ms` |

## 3. Local Concurrent Catalog Bursts (`portrait_compact_webp`)

| Batch Size | Success Count | Wall Time | p50 Latency | p95 Latency |
|---:|---:|---:|---:|---:|
| 1 | 1 / 1 | `39.51 ms` | `39.43 ms` | `39.43 ms` |
| 6 | 6 / 6 | `126.67 ms` | `108.78 ms` | `125.46 ms` |
| 12 | 12 / 12 | `230.11 ms` | `205.32 ms` | `228.51 ms` |
| 24 | 24 / 24 | `440.75 ms` | `424.49 ms` | `434.38 ms` |

## 4. Reference Comparison Baselines (From UnifiedMeta `0.6.0`)

Measured earlier on physical Airtel 5G & simulated `700 ms / 256 Kbps down / 96 Kbps up` (`UNI-Metadata-Sync/docs/COMPATIBILITY-REPORT.md`):
- **Default Provider CDNs (Airtel 5G):** Warm TTFB median `122 ms`, decode `158 ms`, size `53–474 KB`.
- **Direct Posters+ (`CF-Cache-Status: DYNAMIC`):** Warm TTFB median `361 ms`, decode `461 ms`, size `65–128 KB`.
- **UnifiedMeta Edge-Cached `/poster` (`caches.default`):** Warm unthrottled median `39–72 ms`; rescued slow-mobile Kitsu anime (`6/6` vs `1/6` on `195 KB–5.10 MB` raw Kitsu PNGs).

## 5. Pending Live & Mobile Measurements (Blocked on Authorized Staging)

1. End-to-end Workers Caching (`ArtworkCacheTier` `Cf-Cache-Status: HIT`) & R2 L2 hit timings across `100–200` real titles.
2. Live Cloudflare dashboard verification of whether chained `.draw()` operations count as `1` or `1 + N` billed unique transformations.
3. Physical Airtel 5G / Jio 5G / `256 Kbps` browser & Nuvio Android `1.0.1` catalog-row comparisons against Direct Posters+ and Pictorium.
