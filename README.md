<p align="center">
  <img src="docs/logo.svg" alt="UnifiedPoster mark" width="88" height="88" />
</p>

<h1 align="center">UnifiedPoster</h1>

<p align="center">
  <strong>Identity-First, Cloudflare-Native Artwork, Transparent Logo &amp; Episode Thumbnail Engine</strong><br/>
  Built for Stremio, Nuvio (Android, Android TV, Web), UnifiedMeta, AIOMetadata, and AniSync
</p>

<p align="center">
  <img src="docs/og-image.png" alt="UnifiedPoster architectural overview banner" width="820" />
</p>

---

## What Problem UnifiedPoster Solves

1. **Origin Latency & Slow-Mobile Timeouts:** External poster generators (`CF-Cache-Status: DYNAMIC`) add `315–480 ms` warm origin TTFB on 5G (`361 ms` TTFB / `461 ms` decode on Airtel 5G), while unoptimized upstream artwork (raw Kitsu `195 KB–5.10 MB` PNGs or `441–462 KB` TVDB covers) stalls slow mobile links (`1/6` Kitsu assets completed in `25 s` on `256 Kbps` simulation; TVDB covers took `14.6–15.5 s`).
2. **Anime Season, Split-Cour & Remake Collisions:** Generic IMDb/TMDB series lookups collapse *Bleach (2004)* onto *TYBW Part 1/2*, *Demon Slayer* movies onto TV recuts, *Tomodachi Game* anime onto live-action dramas, and *One Piece 3D2Y* onto double-titled covers.
3. **Upcoming & Newly Releasing Titles Must Arrive on Time:** Catalog rows, episode lists, and streams flow from `UNI-Metadata-Sync` / AIOMetadata / AniSync with **`0 ms` dependency on UnifiedPoster**. For upcoming or current-year releases (e.g., an imminent film release window or new anime cour), UnifiedPoster tightens caching to **`1 h` edge / `12 h` R2 / `60 s` `404`** so newly published key art lands rapidly.
4. **Shared Cloudflare Free Account Safety:** Engineered in strict TypeScript to consume at most `10%` of Cloudflare's daily Worker request allowance (`10,000/day`), `20%` of Free R2 storage (`2 GB`), and bounded monthly Images transforms (`3,000/month`) across a 5-service ecosystem.

---

## Architecture & Ecosystem Integration

### Request & Multi-Layer Cache Flow

```mermaid
flowchart TD
  Client["Stremio / Nuvio Android / Nuvio TV / Nuvio Web / UnifiedMeta"] --> Gateway["Default Worker Gateway"]
  Gateway -->|"Private up1. / sig / auth"| Isolated["Direct Isolated Route (Private Cache)"]
  Gateway -->|"Public canonical query URL"| EdgeTier["ArtworkCacheTier Worker Entrypoint"]
  EdgeTier -->|"L1 Edge / Cache API Hit"| Client
  Isolated --> R2Check{"L2 R2 Cache Hit?"}
  EdgeTier -->|"L1 Miss"| R2Check
  R2Check -->|"ETag matches If-None-Match"| NotMod["HTTP 304 Not Modified (0 B body)"]
  R2Check -->|"Fresh R2 stream"| StreamR2["Stream R2 Object + Populate L1 GET"]
  R2Check -->|"Miss / Stale"| Admission["Quota Admission (70 / 85 / 95 / 100%) + Single-Flight Coalesce"]
  Admission -->|"Over Quota / Error"| LKG{"L3 LKG in R2?"}
  LKG -->|"Yes"| ReturnLKG["Serve Preset-Scoped LKG"]
  LKG -->|"No"| SafeFB["Trusted CDN 302 or 404/503 (0 ms Meta Delay)"]
  Admission -->|"Admitted"| Resolve["Crosswalk Identity + Bounded Provider Fetch"]
  Resolve --> Render["env.IMAGES (.transform + scrim + optical logo + badge)"]
  Render --> Persist["Write R2 + LKG -> Return WebP/PNG"]
```

### 5-Service Ecosystem & Resource Allocation

| Service | Host Runtime | Cloudflare Free Usage | Ecosystem Role |
|---|---|---|---|
| [`UNI-Metadata-Sync`](https://github.com/Biraj2004/UNI-Metadata-Sync) | Cloudflare Workers Free | Primary metadata Worker (`~90k` req/day headroom shared; `0` R2 ops, `0` Images) | Aggregated Stremio/Nuvio catalog, metadata, native IDs & episode lists |
| **UnifiedPoster** (`this repository`) | Cloudflare Workers Free + GitHub Pages (`docs/`) | Capped `10,000` req/day (`10%`), `2 GB` R2 (`20%`), `3,000` Images/mo (`60%` max) | Artwork compositor, transparent title `/logo`, & `/thumbnail` engine |
| [`NuvioWebEnhanced`](https://github.com/Biraj2004/nuvio-web-enhanced) | Vercel / Static Web | `0%` Cloudflare usage | Browser media client displaying posters, landscapes, logos & episode stills |
| [`torbox-library-sync-addon`](https://github.com/Biraj2004/torbox-library-sync-addon) | Vercel Serverless | `0%` Cloudflare usage | Personal TorBox cloud debrid stream resolver |
| [`nuvio-google-search`](https://github.com/Biraj2004/nuvio-google-search) | Chrome / Firefox MV3 Extension | `0%` Cloudflare usage | Client-side search overlay launching titles into Nuvio Web |

```mermaid
flowchart LR
  Ext["nuvio-google-search (Browser MV3)"] -->|Opens Title| Web["NuvioWebEnhanced / Nuvio Mobile & TV"]
  Web -->|Catalog & Meta JSON| UM["UNI-Metadata-Sync (Cloudflare Free)"]
  Web -->|Direct Cloud Streams| TB["TorBox Library Sync (Vercel)"]
  UM -->|"Poster Template (Custom /poster Slot)"| UP["UnifiedPoster Worker (CF Free + R2 + Images)"]
  Web -->|"Direct /poster, /logo, /thumbnail"| UP
  Pages["GitHub Pages (docs/)"] -.->|"Static Configurator & Public URL Templates"| UM
```

---

## Pairing UnifiedPoster with UnifiedMeta (Global One-URL Setup)

Instead of pasting a Posters+ URL into `UNI-Metadata-Sync`'s custom poster URL setting:

1. Deploy your free Cloudflare Worker (`npx cf deploy`) so your TMDB/TVDB/Fanart/MDBList API keys stay inside your own Cloudflare account secrets.
2. Open the configurator on your deployed Worker domain (auto-detects URL) or GitHub Pages (`docs/`), configure preferences, and copy the **Global One-URL Template (One URL for Everything — Movies, TV, Anime, Portrait, Landscape, Logo)**:
   ```text
   https://<your-worker>.workers.dev/poster?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&shape={shape}
   ```
   *(Or prefix with your sealed `/up1.<token>` when storing per-user keys without Worker `.env` secrets.)*
3. Paste that single URL into `UNI-Metadata-Sync`'s custom poster slot and use your single UnifiedMeta addon inside Stremio / Nuvio Mobile / Android TV / Web.
4. **Why this stays fast & fail-safe:**
   - UnifiedMeta hashes and wraps downstream poster requests with its own HMAC guard and enforces `redirect: "manual"` with a ~`4.5 s` timeout (matching UnifiedPoster's internal `4.2 s` generation deadline).
   - **Important optimization:** When called from UnifiedMeta, omit `&fb=` on the outbound template so any rare miss or `95%+` quota cutoff returns clean `404`/`503` instead of `302`, allowing `UNI-Metadata-Sync` to fall back instantaneously to its verified native provider poster.
   - Because UnifiedPoster persists rendered WebP outputs in R2 and serves `ETag` `304 Not Modified`, repeat PoP misses no longer re-hit origin compute or Images transforms ([`guides/ARCHITECTURE.md`](guides/ARCHITECTURE.md)).

---

## Frequently Asked Questions (FAQ)

<details>
<summary><strong>Do I need a credit card or billing on Cloudflare, and how do I stay $0 Free?</strong></summary>

1. **Zero-Card Default Mode (`npx cf deploy`):** Uses **Workers Free** (`100,000 req/day`) + **Images Free** (`5,000` unique transformations/month) + **Workers Edge Cache** (`ArtworkCacheTier`). **No credit card or billing activation is required.** When Cloudflare Images Free reaches `5,000` monthly transforms, it hard-stops new unseen transforms with error `9422` (`$0` surprise charges).
2. **Optional R2 Persistence (`npx cf deploy -m r2`):** Adds 30-day multi-PoP R2 storage (`10 GB`, `1M Class A`, `10M Class B` included free/mo). Enabling R2 on Cloudflare requires a card/PayPal on file and has **no platform hard spending cap**, so keep R2 disabled unless you need multi-month persistence, enable Cloudflare billing notifications, and lock your Worker (`REQUIRE_SIGNED_PUBLIC_URLS="true"`).

</details>

<details>
<summary><strong>Why is a Worker URL needed, and how do I stop strangers from using my quota?</strong></summary>

Static GitHub Pages (`https://biraj2004.github.io/Unified-Poster--Addon/`) serves only HTML/CSS/JS. Anyone wanting to use UnifiedPoster brings their own free Cloudflare Worker (**Bring Your Own Worker**) by deploying in 4 commands below — zero load touches your account. On your own Worker, once you seal your `/up1.<token>` URL, set `REQUIRE_SIGNED_PUBLIC_URLS="true"` in Worker settings: unsigned `/poster`, unauthenticated `POST /api/setup`, and server-key `/api/search` all return HTTP `403` (`0` quota consumed). Deleting the Worker stops all Workers and Images usage immediately.

</details>

<details>
<summary><strong>Why use UnifiedPoster instead of Posters+, Pictorium, or RPDB?</strong></summary>

1. **Zero Season/Anime Pollution:** Prevents Season 2+ cours, OVAs, and specials (*Bleach TYBW*, *Demon Slayer* arcs, split cours) from collapsing onto Season 1 parent art, while dynamically chaining Kitsu -> AniList (`PREQUEL` relation check) -> TVDB -> TMDB Animation (`genre 16`) for niche/old/movie anime without bloated lookup tables.
2. **No Double-Logo Overlap:** Community-voted TMDB textless confidence (`voteCount >= 2`), explicit `isTextless: false` locks on fallback/Kitsu/AniList art, and landscape textless selection stop logos from double-stamping over already-titled posters.
3. **Zero External VPS & Shared Cloudflare Free Budget:** Runs cleanly inside Cloudflare Workers Free + R2 + Images with zero catalog/meta latency impact on `UNI-Metadata-Sync`.

</details>

<details>
<summary><strong>Does UnifiedPoster delay newly released titles or Stremio catalogs?</strong></summary>

No. `UNI-Metadata-Sync` delivers catalogs and episode metadata directly (`0 ms` coupling). For upcoming or newly released titles (current release year window), UnifiedPoster drops edge TTL to `1 h`, R2 persistence to `12 h`, and `404` retry suppression to `60 s` so newly published art lands promptly.

</details>

---

## Before vs After Metrics Summary

*(Measured references from `UNI-Metadata-Sync`'s Airtel 5G / `256 Kbps` audit and local `workerd` runs in [`benchmarks/results/local-workerd-benchmark.json`](benchmarks/results/local-workerd-benchmark.json). Live Cloudflare staging PoP & USB 5G tests are pending authorized deployment.)*

| Dimension | Before (Direct Posters+ / Raw CDNs) | After (UnifiedPoster `0.1.0`) |
|---|---|---|
| **Mobile Origin Cache Behavior** | `CF-Cache-Status: DYNAMIC`; `361 ms` warm TTFB / `461 ms` decode (Airtel 5G) | Two-tier `ArtworkCacheTier` + `caches.default` + streaming R2 (`ETag` `304 Not Modified`) |
| **Slow 256 Kbps / 5G Payload Size** | Raw Kitsu `195 KB–5.10 MB` (`1/6` completed); TVDB `441–462 KB` (`14.6–15.5 s`) | Targeted presets (`300x450` / `500x750` WebP, ~`40–80 KB` target) |
| **Local `workerd` Uncached Render** | External Python/Sharp VPS | Portrait Compact `51.44 ms` p50; Portrait Standard `72.36 ms` p50 / `85.25 ms` p95 |
| **Warm Edge & Conditional Cache (`r2`)** | Full origin fetch on miss (`315–480 ms`) | **`12–22 ms` (`EDGE_HIT`) & `304 EDGE_HIT_304` (`0 B` body) across 6 live titles (`12.4–33.0 KB`)** |
| **Standalone Logo WebP (`160x64`)** | Coupled inside poster endpoint | Dedicated `/logo`: `17.80 ms` p50 / `22.50 ms` p95, forces alpha PNG/WebP (never JPEG) |
| **Concurrent `24`-Poster Burst** | — | **`469.20 ms` wall (`24/24` OK, `440.88 ms` p50 / `460.54 ms` p95)** |
| **Upcoming Release Freshness** | `24 h` edge / `30 d` R2 / `1 h` `302` fallback | **`1 h` edge / `12 h` R2 / `60 s` `404` / `5 min` `302`** |
| **Test & Verification Gate** | `46/46` initial | **Full Vitest suite + `0` lint warnings + bundle resource guard** |

---

## Deploy Your Own Free Cloudflare Worker (Quick Start)

### Option A: Zero-Card Free Tier (Recommended Default — Workers Free + Images Free + Edge Cache)

No credit card required; Cloudflare hard-stops at Free allowances:

```bash
git clone https://github.com/Biraj2004/Unified-Poster--Addon.git
cd Unified-Poster--Addon
npm ci
npx cf auth login
npm run deploy
```

Set your Worker secrets (Dashboard -> **Workers & Pages -> `unifiedposter` -> Settings -> Variables and Secrets**, or via CLI):

```bash
npx cf workers secrets update ADMIN_TOKEN --worker unifiedposter --type secret_text --text "<64-char-hex>"
npx cf workers secrets update POSTER_SIGNING_SECRET --worker unifiedposter --type secret_text --text "<64-char-hex>"
npx cf workers secrets update TMDB_API_KEY --worker unifiedposter --type secret_text --text "<YOUR_TMDB_KEY>"
# Optional enrichment keys:
# npx cf workers secrets update FANART_API_KEY --worker unifiedposter --type secret_text --text "<YOUR_FANART_KEY>"
# npx cf workers secrets update TVDB_API_KEY --worker unifiedposter --type secret_text --text "<YOUR_TVDB_KEY>"
# npx cf workers secrets update MDBLIST_API_KEY --worker unifiedposter --type secret_text --text "<YOUR_MDBLIST_KEY>"
```

1. Open `https://unifiedposter.<your-subdomain>.workers.dev/`, configure your preferences (enter **Worker Admin Passcode** under Advanced Settings if locking right away), and copy your **UnifiedMeta Global URL** (`/up1.<token>/poster?...`).
2. Lock down your Worker against uninvited internet traffic by setting `REQUIRE_SIGNED_PUBLIC_URLS="true"` in Worker Variables.

### Option B: Optional R2 30-Day Cache (`deploy:r2`)

Only if you have enabled Cloudflare R2 + Billing Notifications and want 30-day R2 + LKG persistence:

```bash
npx cf r2 buckets create unifiedposter-artwork
npm run deploy:r2
```

### Local Development & Static GitHub Pages UI

```bash
copy .dev.vars.example .dev.vars
npm run typecheck
npm run lint
npm test
npm run dev
```

For static **GitHub Pages** hosting, enable **Settings -> Pages -> Deploy from a branch -> `main` -> `/docs`**.

To tear down completely anytime: delete `unifiedposter` via `npx cf workers delete unifiedposter` (and `npx cf r2 buckets delete unifiedposter-artwork` if Option B was used).

---

## Guides

- [Architecture, Anime Parity & Caching](guides/ARCHITECTURE.md)
- [Configuration, API & Posters+ Baseline Mapping](guides/CONFIGURATION.md)
- [Deployment, Security, Local Testing & Rollback](guides/DEPLOYMENT.md)
- [Benchmark Report (Before vs After)](guides/BENCHMARK-REPORT.md)

---

## Author, Credits & License

- **Author & Maintainer:** **Biraj Sarkar** ([iambiraj.vercel.app](https://iambiraj.vercel.app) · [@Biraj2004](https://github.com/Biraj2004) · `birajsarkar67@gmail.com`)
- **Upstream Projects Studied & Credited:** [UmbraProjects/PostersPlus](https://github.com/UmbraProjects/PostersPlus) (`AGPL-3.0`), [Eful97/Pictorium](https://github.com/Eful97/Pictorium) (`AGPL-3.0` + Section 7(b)), [Biraj2004/UNI-Metadata-Sync](https://github.com/Biraj2004/UNI-Metadata-Sync) (`AGPL-3.0-or-later`), [NuvioMedia/NuvioMobile](https://github.com/NuvioMedia/NuvioMobile) (`GPL-3.0`), [Biraj2004/nuvio-web-enhanced](https://github.com/Biraj2004/nuvio-web-enhanced), [cedya77/aiometadata](https://github.com/cedya77/aiometadata), [atharvkharbade/anisync-addon](https://github.com/atharvkharbade/anisync-addon), [Stremio/stremio-addon-sdk](https://github.com/Stremio/stremio-addon-sdk), and [Kometa-Team/Anime-IDs](https://github.com/Kometa-Team/Anime-IDs) (`MIT`). See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) and [NOTICE](NOTICE) for full pinned revisions and attribution details.
- **License:** [GNU AGPL-3.0-or-later](LICENSE).
