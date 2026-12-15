# Stage 0 — Shared Cloudflare Account Resource Budget

UnifiedPoster shares a **Cloudflare Free** account with **UnifiedMeta** (`UNI-Metadata-Sync`, currently averaging ~2.3k–4.5k requests/day) and potentially other services. UnifiedPoster must operate conservatively inside project-level ceilings well below account limits.

---

## 1. Account Allowances vs. UnifiedPoster Budgets

Verified against Cloudflare documentation on 2026-12-16:

| Resource | Cloudflare Free Allowance (Account) | UnifiedPoster Default Budget | Approved Expansion Ceiling | Notes |
|---|---:|---:|---:|---|
| Worker requests | 100,000 / day | **10,000 / day** | 10,000 / day | Hard project cap (do not expand without owner approval). |
| Worker HTTP CPU | 10 ms / request | **p95 < 5 ms** | < 10 ms | Cache hits on `ArtworkCacheTier` consume 0 ms Worker CPU; R2 streams avoid full buffering. |
| Images transformations | 5,000 / month | **3,000 / month** | 3,000 / month | Account limit returns error `9422` at 5,000; keep 2,000/month headroom for other Workers/tests. |
| R2 storage (Standard) | 10 GB-month | **2 GB** | 3 GB | Stored compressed WebP (~40–80 KB/poster ≈ 25,000–50,000 posters in 2 GB). |
| R2 Class A ops (write/list) | 1,000,000 / month | **100,000 / month** | 150,000 / month | Only on cache misses/writes/lifecycle cleanup — never on cache hits. |
| R2 Class B ops (read/head) | 10,000,000 / month | **1,000,000 / month** | 1,500,000 / month | Single `R2.get()` on L1 miss (never `head()` followed by `get()`). |

---

## 2. Transformation Accounting Semantics

Per Cloudflare Images pricing docs (Dec 8, 2026):
- **Unique transformations:** Each unique `(source_image, transform_params)` pair per calendar month counts as 1 transformation.
- **`.info()` calls:** Free (0 transformations).
- **Multi-step chains vs. nested `.input()` overlays:** Must be empirically measured in Stage 1 PoC! Conservatively, assume **1 transformation per base `.input()...output()`** PLUS **1 transformation per distinct nested `.input(...).transform(...)` or `.text(...)` sub-chain** until live Cloudflare dashboard metrics prove whether chained `.draw()` operations bill as 1 or N transformations.
- **Preview & warming protection:**
  - Live configuration previews use client-side CSS composition by default; server-rendered preview requests are rate-limited and capped to compact dimensions (`300×450`).
  - Background cache warming is **disabled by default** (`ENABLE_BACKGROUND_WARMING=false`).

---

## 3. Threshold Admission Policy

| Budget Utilization | Admission State | Behavior |
|---|---|---|
| `< 70%` | `normal` | Full bounded operation: foreground renders, R2 persistence, optional pre-approved warming (if enabled). |
| `70% – 84%` | `conserve` | Disable background warming and nonessential previews; serve foreground renders normally. |
| `85% – 94%` | `foreground_only` | Serve L1/L2/L3 caches; allow only foreground canonical portrait/landscape/thumbnail renders for uncached titles; skip optional multi-layer badges if needed. |
| `95% – 99%` | `reject_new_transforms` | Reject new transformations and previews (`ALLOW_NEW_TRANSFORMS=false`); serve L1/L2/L3 cache or `302` redirect to trusted original artwork. |
| `>= 100%` | `cache_only` | Zero `env.IMAGES` calls, zero new R2 Class A writes; serve existing edge/R2/LKG cache or `302` trusted original fallback (`Retry-After` / short `no-store` for transient fallback). |

---

## 4. Accounting Overhead Rules

1. **Zero R2 writes on ordinary hits:** L1 Workers Caching hits do not run the Worker; L2 R2 hits issue a single `env.ARTWORK_BUCKET.get(key)` (1 Class B op) and zero writes.
2. **Coarse isolate-local tracking + bounded periodic sync (or SQLite DO only if strictly required):** Track isolate counters in memory and flush/sample only when transformations or R2 Class A writes occur, or fail safely (degrade toward `conserve`/`cache_only`) if quota state cannot be verified.
3. **Provider API protection:** Respect MDBList `X-RateLimit-Remaining`/`Reset`, AniList `Retry-After` cooldowns, and TMDB/TVDB timeouts; never let provider retries burn Worker CPU or subrequest budgets (`50/request` limit).
