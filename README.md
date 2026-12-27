<div align="center">
  <img src="docs/logo.svg" alt="UnifiedPoster mark" width="88" height="88" />

  <h1>UnifiedPoster</h1>

  <p><strong>Identity-First, Cloudflare-Native Artwork, Transparent Logo &amp; Episode Thumbnail Engine</strong><br/>
  Built for Stremio, Nuvio (Android, Android TV, Web), <a href="https://uni-metadata-sync.newkid.workers.dev/">UnifiedMeta</a>, <a href="https://dupur-matinee.newkid.workers.dev/">Dupur Matinee</a>, <a href="https://aiometadatafortheweebs.midnightignite.me/configure/">AIOMetadata</a>, and AniSync</p>

  <p>
    <a href="https://biraj2004.github.io/Unified-Poster--Addon/">Open Static Configurator</a> ·
    <a href="https://uni-metadata-sync.newkid.workers.dev/">Hosted UnifiedMeta</a> ·
    <a href="https://dupur-matinee.newkid.workers.dev/">Hosted Dupur Matinee</a> ·
    <a href="guides/ARCHITECTURE.md">Architecture</a> ·
    <a href="guides/CONFIGURATION.md">Configuration &amp; Templates</a> ·
    <a href="guides/DEPLOYMENT.md">Cloudflare Free Deploy &amp; Lockdown</a> ·
    <a href="guides/BENCHMARK-REPORT.md">Benchmarks</a>
  </p>

  <p>
    <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/version-0.1.0-176357?style=flat-square" alt="Version 0.1.0" /></a>
    <a href="https://github.com/Biraj2004/Unified-Poster--Addon/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Biraj2004/Unified-Poster--Addon/ci.yml?branch=main&amp;style=flat-square&amp;label=CI" alt="CI status" /></a>
    <a href="tests/"><img src="https://img.shields.io/badge/tests-68%20passing-176357?style=flat-square" alt="68 passing tests" /></a>
    <a href="guides/DEPLOYMENT.md"><img src="https://img.shields.io/badge/Cloudflare-Workers%20Free%20(%240)-F38020?style=flat-square&amp;logo=cloudflareworkers&amp;logoColor=white" alt="Cloudflare Workers Free" /></a>
    <a href="tsconfig.json"><img src="https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&amp;logo=typescript&amp;logoColor=white" alt="Strict TypeScript" /></a>
    <a href="package.json"><img src="https://img.shields.io/badge/Node.js-22%20%7C%2024%20%7C%2026-339933?style=flat-square&amp;logo=nodedotjs&amp;logoColor=white" alt="Node.js 22, 24, or 26" /></a>
    <a href="guides/CONFIGURATION.md"><img src="https://img.shields.io/badge/clients-Stremio%20%26%20Nuvio-17373a?style=flat-square" alt="Stremio and Nuvio clients" /></a>
    <a href="SECURITY.md"><img src="https://img.shields.io/badge/security-AES--256--GCM%20%2B%20Lockdown-17373a?style=flat-square" alt="AES-256-GCM Security" /></a>
    <a href="PRIVACY.md"><img src="https://img.shields.io/badge/privacy-zero--DB-17373a?style=flat-square" alt="Zero-database privacy" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0--or--later-17373a?style=flat-square" alt="AGPL-3.0-or-later license" /></a>
  </p>

  <img src="docs/og-image.png" alt="UnifiedPoster architectural overview banner" width="820" />
</div>

---

## What Problem UnifiedPoster Solves (In Plain English)

1. **No Blank Posters & No Overlapping Logos:** External tools often stick a second logo on an already-titled cover, or show a blank textless poster (*Detective Conan*) when a logo is missing or couldn't be drawn. UnifiedPoster strictly separates textless vs titled art, never double-stamps titled posters (`isTextless: false`), and automatically swaps to the highest-rated titled poster whenever a logo overlay cannot run.
2. **No `"IMAX / Coming Soon"` Promo Hijacks:** On TMDB, many theatrical/IMAX announcement posters are mis-tagged as `"No Language"` (`null`) with only `1–2` low votes (*Demon Slayer: Infinity Castle*, *Dr. STONE*). UnifiedPoster penalizes low-confidence `<3`-vote `"No Language"` uploads so community-voted main key visuals win cleanly.
3. **Exact Anime Seasons, Split Cours & Episode Stills:** Stops *Bleach: Thousand-Year Blood War* (`kitsu:43078`) from collapsing onto 2004 *Bleach*, *Tomodachi Game* anime from mixing with the live-action drama, and Season 2 split cours from reverting to Season 1 art—while chaining **IMDb -> TMDB `/find` + TVDB `/search/remoteid` in parallel**, **direct `tvdb:<id>` -> TMDB**, and `/thumbnail`-only **TVDB official/absolute + Kitsu `/episodes` + TMDB multi-season episode still** resolution (with strict sequel Season 1 guards and zero extra calls on `/poster`, `/landscape`, or `/logo`).
4. **Clean Missing/Unreleased & Backup Failover:** If an upcoming title has only clean teaser art and no uploaded logo yet, it cleanly shows the logo-less teaser (`1h` edge TTL). If zero art exists anywhere yet (`artwork_unavailable`), default templates return HTTP `404` (`5m` TTL) so **UnifiedMeta** and **AIOMetadata** trigger your backup poster service automatically—or enable `&placeholder=1` for a sleek slate PNG on direct clients without a backup proxy.
5. **Fast on Mobile 5G & Free on Cloudflare (`$0` Default):** Serves lightweight compact WebP posters (`~12–33 KB`) from Cloudflare's edge instead of `195 KB–5.10 MB` raw PNGs, uses **zero payment card** by default (Workers Free + Images Free + `ArtworkCacheTier`), and caps itself at `10%` of Cloudflare's `100k`/day Free allowance so your other services (`UNI-Metadata-Sync`) keep `90%` headroom.

---

## Visual Architecture & Artwork Decision Flow

<p align="center">
  <img src="assets/diagrams/architecture-overview.svg" alt="UnifiedPoster Request and Multi-Layer Cache Flow" width="900" />
</p>

<p align="center">
  <img src="assets/diagrams/artwork-decision-tree.svg" alt="UnifiedPoster Artwork and Missing-Fallback Decision Tree" width="900" />
</p>

---

## 6-Service Ecosystem Integration

> **Hosting Status Note:** **UnifiedMeta** (`uni-metadata-sync.newkid.workers.dev`) and **Dupur Matinee** (`dupur-matinee.newkid.workers.dev`) are already hosted live and currently use **Posters+** directly. **UnifiedPoster** (`this repository`) is complete and tested as an on-demand **Bring-Your-Own-Worker** fallback engine (`$0` Cloudflare Workers Free)—ready to deploy whenever you want self-hosted artwork replacement.

<p align="center">
  <img src="assets/diagrams/ecosystem-flow.svg" alt="6-Service Personal Streaming Ecosystem Map" width="900" />
</p>

| Service | Host Runtime | Cloudflare Free Usage | Ecosystem Role |
|---|---|---|---|
| [`UNI-Metadata-Sync` (`UnifiedMeta`)](https://uni-metadata-sync.newkid.workers.dev/) | **Hosted Live** (Cloudflare Workers Free) | Primary metadata Worker (`~90k` req/day shared headroom) | Catalogs, metadata, native IDs, episode lists & AniSync grace failover ([repo](https://github.com/Biraj2004/UNI-Metadata-Sync)) |
| [`Dupur Matinee`](https://dupur-matinee.newkid.workers.dev/) | **Hosted Live** (Cloudflare Workers Free) | Independent Worker (`$0` Free tier) | Single-catalog Bengali cinema archive (`Dupur Bengali Movies`, imported via MidnightIgnite AIOMetadata into UnifiedMeta) ([repo](https://github.com/Biraj2004/Dupur-Matinee)) |
| **UnifiedPoster** (`this repository`) | Self-Hosted on Demand (Workers Free + GitHub Pages `docs/`) | Capped `10,000` req/day (`10%`), `3,000` Images/mo (`60%`), optional R2 | Artwork compositor, transparent title `/logo`, & `/thumbnail` engine |
| [`NuvioWebEnhanced`](https://nuvio-web-enhanced-rho.vercel.app/) | **Hosted Live** (Vercel / Static Web) | `0%` Cloudflare usage | Browser media client with SWR manifests, UTC release guard & aligned TMDB stills ([repo](https://github.com/Biraj2004/nuvio-web-enhanced)) |
| [`torbox-library-sync-addon`](https://github.com/Biraj2004/torbox-library-sync-addon) | Vercel Serverless / Docker | `0%` Cloudflare usage | Personal TorBox cloud debrid stream resolver |
| [`nuvio-google-search`](https://github.com/Biraj2004/nuvio-google-search) | Chrome / Firefox MV3 Extension | `0%` Cloudflare usage | Search overlay launching verified IMDb/TMDB/Kitsu matches into Nuvio Web |

---

## Pairing UnifiedPoster with UnifiedMeta & Dupur Matinee

Install **only [`UnifiedMeta`](https://uni-metadata-sync.newkid.workers.dev/)** across all your Stremio / Nuvio devices (with [**Dupur Matinee**](https://dupur-matinee.newkid.workers.dev/) bundled through [**MidnightIgnite AIOMetadata**](https://aiometadatafortheweebs.midnightignite.me/configure/)) and connect UnifiedPoster as UnifiedMeta's **Custom Poster URL** whenever you choose to host your own Worker:

1. Deploy your own private Worker (see Quick Start below) so your TMDB/TVDB/Fanart/MDBList/MAL keys stay encrypted inside Cloudflare Secrets.
2. Open your Worker's configurator (`https://unifiedposter.<your-subdomain>.workers.dev/`), enter your **Admin Token** (leave provider key inputs empty to reuse Worker Secrets cleanly), customize logo/source presets, and copy the **Global One-URL (UnifiedMeta)**:
   ```text
   https://<your-worker>.workers.dev/up1.<token>/poster?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&shape={shape}
   ```
3. Paste that single URL into [UnifiedMeta](https://uni-metadata-sync.newkid.workers.dev/)'s **Custom Poster URL** field (leaving `&fb=` omitted). Any movie imported from **Dupur Matinee** via **AIOMetadata** carries verified `tt*` / `tmdb:*` IDs and automatically resolves cleanly or falls back to Dupur's native poster on HTTP `404`.
4. **Why it stays resilient:** `UNI-Metadata-Sync` wraps poster fetches with a `5.5 s` budget (`4.2 s` inside UnifiedPoster) and a `360 / 60 s` uncached poster limit (keep Home-visible rows at `30` or fewer combined—extra Discover, Search, and Genre-filter catalogs don't load at Home startup), strips credential query strings automatically, caches posters cleanly at the edge (`1d`/`7d` SWR), and falls back immediately to native provider posters if UnifiedPoster returns `404`/`503`. Across all layers, [`UNI-Metadata-Sync`](https://github.com/Biraj2004/UNI-Metadata-Sync), [`NuvioWebEnhanced`](https://github.com/Biraj2004/nuvio-web-enhanced), and UnifiedPoster (`/thumbnail`) share the same placeholder filter—stripping fake `missing_thumbnail.png` URLs so clients receive clean stills while enforcing UTC-safe `+1 TBA` episode rosters.

---

## Frequently Asked Questions (FAQ)

<details>
<summary><strong>Do I need a credit card or billing on Cloudflare? How do I keep it $0 Free?</strong></summary>

* **Card-Free Default (`npm run deploy:setup`):** Uses **Workers Free** (`100,000 req/day`), **Images Free** (`5,000` unique transforms/month hard-stopped with error `9422`), and **Workers Edge Cache** (`ArtworkCacheTier`). **No credit card or billing is required (`$0.00` hard cap).**
* **Optional R2 Mode (`npx cf deploy -m r2`):** Adds 30-day R2 + LKG object persistence (`10 GB`, `1M Class A`, `10M Class B` free/mo). R2 requires billing on file on Cloudflare and has no hard platform spend cap, so keep R2 disabled unless needed and set Cloudflare billing alerts + `deploy:lock`.

</details>

<details>
<summary><strong>How do I deploy my own Worker securely and lock strangers out?</strong></summary>

Static GitHub Pages (`https://biraj2004.github.io/Unified-Poster--Addon/`) hosts only HTML/CSS/JS—no shared server runs behind it (**Bring Your Own Worker**). On your own deployed Worker:
1. Deploy from **Cloudflare Dashboard -> Workers & Pages -> Create -> Import Git Repository** (`npm run build` / `npx cf deploy`) and add your Worker secrets (`ADMIN_TOKEN`, `POSTER_SIGNING_SECRET`, `TMDB_API_KEY`, etc.).
2. Generate your `/up1.<token>` Global One-URL in the UI using your `ADMIN_TOKEN`.
3. Set Variable **`REQUIRE_SIGNED_PUBLIC_URLS` = `true`** in **Cloudflare Dashboard -> Settings -> Variables and Secrets**. Unsigned `/poster`, unauthenticated `POST /api/setup` (`403 setup_locked`), and server-key `/api/search` (`403 search_locked`) reject strangers with `0` upstream or Images cost. Deleting the Worker stops all usage immediately.

</details>

<details>
<summary><strong>What happens if a movie or show has no poster or no logo yet?</strong></summary>

1. **Key visual exists, 0 logos yet:** If an official titled poster exists, UnifiedPoster serves that so it isn't blank. If truly **only** a textless teaser exists and 0 logos/titled covers exist anywhere, UnifiedPoster serves that clean logo-less image with a short `1 h` upcoming-release edge TTL.
2. **Nothing uploaded anywhere yet (`artwork_unavailable`):** Default templates return HTTP `404` (`5 min` TTL) so **UnifiedMeta** or **AIOMetadata** falls back cleanly to your backup poster service (RPDB / Top Posters / native provider art). For standalone direct clients without failover, enable the UI checkbox **Serve Slate Placeholder PNG on Miss** (`&placeholder=1`).

</details>

<details>
<summary><strong>Why use UnifiedPoster instead of Posters+ or RPDB?</strong></summary>

* Parallel **IMDb -> TMDB + TVDB `/search/remoteid`** + **direct `tvdb:` -> TMDB** + **Kitsu -> AniList -> TVDB/TMDB** keeps working even when one upstream stalls.
* Eliminates mis-tagged `1–2` vote TMDB `"No Language"` promo banners (*Infinity Castle* IMAX Sept 12), square/crest logo drops, and blank unlabelled posters (*Detective Conan*).
* Zero external Python/VPS backend; runs purely inside your private Cloudflare Free quota.

</details>

---

## Before vs After Metrics Summary

*(Local `workerd` runs measured in [`benchmarks/results/local-workerd-benchmark.json`](benchmarks/results/local-workerd-benchmark.json); external comparison baselines from [`guides/BENCHMARK-REPORT.md`](guides/BENCHMARK-REPORT.md). Live Cloudflare Edge PoP & physical USB 5G measurements require deployment.)*

| Dimension | Before (Direct Posters+ / Raw CDNs) | After (UnifiedPoster `0.1.0`) |
|---|---|---|
| **Mobile Origin Cache Behavior** | `CF-Cache-Status: DYNAMIC`; `361 ms` TTFB / `461 ms` decode (Airtel 5G) | `ArtworkCacheTier` L1 Edge + `ETag` `304 Not Modified` (optional R2 L2) |
| **Mobile Payload Size** | Posters+ `65–128 KB`; Raw Kitsu PNGs `195 KB–5.10 MB` | Measured real compact WebP: **`12.4–33.0 KB`** (`300×450` / `320×180`) |
| **Local `workerd` Render Latency** | External VPS | Portrait Compact `51.44 ms` p50; Warm `EDGE_HIT`: **`12–22 ms`** |
| **Concurrent `24`-Poster Burst** | — | **`469.20 ms` wall (`24/24` OK, `440.88 ms` p50)** |
| **Unreleased & Missing Freshness** | Static long TTLs or generic placeholder overlap | **`1 h` edge / `12 h` R2** upcoming; **`5 min` `404`** miss (`100%` AIO/UM failover) |
| **Promo & Blank-Poster Accuracy** | Mis-tagged `2`-vote `null` promo wins; blank unlabelled cover on logo fail | Confidence-filtered TMDB `null`; automatic titled fallback on missing/failed overlay |

---

## Deploy Your Own Free Cloudflare Worker (Website or CLI)

### Option A: Cloudflare Dashboard Website (Manual Git Integration, $0 No Card)

1. Go to [Cloudflare Dashboard](https://dash.cloudflare.com/) -> **Workers & Pages -> Create -> Import a repository** and select your fork/clone of `Unified-Poster--Addon`.
2. Set **Build command** = `npm run build` and **Deploy command** = `npx cf deploy` -> click **Deploy**.
3. Open **Settings -> Variables and Secrets** on your Worker and add **Secret** values for `ADMIN_TOKEN`, `POSTER_SIGNING_SECRET`, `TMDB_API_KEY` *(plus optional `TVDB_API_KEY`, `FANART_API_KEY`, `MDBLIST_API_KEY`, `MAL_CLIENT_ID`)*.
4. Open `https://unifiedposter.<your-subdomain>.workers.dev/`, enter your `ADMIN_TOKEN`, copy your sealed `/up1.<token>` URL for UnifiedMeta, and then add plaintext Variable **`REQUIRE_SIGNED_PUBLIC_URLS` = `true`** in Worker Settings to lock strangers out.

### Option B: CLI Quick Start

```powershell
git clone https://github.com/Biraj2004/Unified-Poster--Addon.git
cd Unified-Poster--Addon
npm ci
npx cf auth login
npx cf deploy
```

### Local Development, Tests & GitHub Pages UI

```powershell
npm run typecheck
npm run lint
npm test
npm run dev
```

For static **GitHub Pages** hosting, enable **Settings -> Pages -> Deploy from a branch -> `main` -> `/docs`**.  
To delete everything cleanly anytime: `npx cf workers delete unifiedposter`.

---

## Guides

* [Architecture, Anime Parity, Decision Flow & Caching](guides/ARCHITECTURE.md)
* [Configuration, API Endpoints & Posters+ Baseline Mapping](guides/CONFIGURATION.md)
* [Cloudflare Free Deployment, Security Lockdown & Rollback](guides/DEPLOYMENT.md)
* [Benchmark Report (Before vs After)](guides/BENCHMARK-REPORT.md)

---

## Author, Credits & License

> **Public Data & Non-Ownership Disclaimer:** UnifiedPoster is an open-source formatting and edge-caching engine only. All media titles, IDs, ratings, posters, backdrops, logos, and episode thumbnails are fetched at request time from publicly available third-party databases (**TMDB, TVDB, Fanart.tv, Kitsu, AniList, MDBList**). None of this third-party metadata or artwork is created, owned, permanently hosted, or claimed by the developer (`Biraj Sarkar` / `@Biraj2004`), and no endorsement or affiliation with those platforms is implied.

* **Author & Maintainer:** **Biraj Sarkar** ([iambiraj.vercel.app](https://iambiraj.vercel.app) · [@Biraj2004](https://github.com/Biraj2004) · `birajsarkar67@gmail.com`)
* **Upstream & Ecosystem Projects Studied & Credited:** [UmbraProjects/PostersPlus](https://github.com/UmbraProjects/PostersPlus) (`AGPL-3.0`), [Eful97/Pictorium](https://github.com/Eful97/Pictorium) (`AGPL-3.0` + Section 7(b)), [Biraj2004/UNI-Metadata-Sync](https://github.com/Biraj2004/UNI-Metadata-Sync) (`AGPL-3.0-or-later`), [NuvioMedia/NuvioMobile](https://github.com/NuvioMedia/NuvioMobile) (`GPL-3.0`), [Biraj2004/nuvio-web-enhanced](https://github.com/Biraj2004/nuvio-web-enhanced), [Biraj2004/torbox-library-sync-addon](https://github.com/Biraj2004/torbox-library-sync-addon) (`AGPL-3.0`), [Biraj2004/nuvio-google-search](https://github.com/Biraj2004/nuvio-google-search) (`MIT`), [cedya77/aiometadata](https://github.com/cedya77/aiometadata), [atharvkharbade/anisync-addon](https://github.com/atharvkharbade/anisync-addon), [Stremio/stremio-addon-sdk](https://github.com/Stremio/stremio-addon-sdk), and [Kometa-Team/Anime-IDs](https://github.com/Kometa-Team/Anime-IDs) (`MIT`). See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) and [NOTICE](NOTICE).
* **License:** [GNU AGPL-3.0-or-later](LICENSE).
