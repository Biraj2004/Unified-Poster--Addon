# System Architecture, Artwork Safety & Caching

## 1. End-to-End Request & Failover Flow

<p align="center">
  <img src="../assets/diagrams/architecture-overview.svg" alt="UnifiedPoster Request and Multi-Layer Cache Flow" width="880" />
</p>

## 2. Artwork, Logo & Missing/Unreleased Decision Rules

<p align="center">
  <img src="../assets/diagrams/artwork-decision-tree.svg" alt="UnifiedPoster Artwork Decision Tree" width="880" />
</p>

1. **Parallel Cross-Provider Discovery (`src/artwork/resolve.ts`, `src/providers/`):**
   - **IMDb IDs:** Run TMDB `/3/find` and TVDB `/v4/search/remoteid` in parallel (`retries: 1`) so TMDB timeouts never starve TVDB or Fanart.
   - **Direct `tvdb:<id>` series:** Resolve matching TMDB entry via `/3/find/{tvdbId}?external_source=tvdb_id` so high-resolution TMDB clearlogos and season posters are available automatically.
   - **Anime namespaces (`kitsu:`, `anilist:`, `mal:`):** Chain Kitsu mappings -> AniList (`PREQUEL` sequel guard) -> TVDB -> strict TMDB Animation (`genre_ids.includes(16)`, `original_language === "ja"`, year `±1`, `title` or `originalTitle` fallback).
2. **Exact-ID Animation vs Live-Action Separation (`src/identity/validate.ts`):**
   - Exact IMDb/TMDB/TVDB matches on TMDB/TVDB are accepted cleanly even when Stremio/UnifiedMeta sends generic `type=movie` or `type=series` for anime (*Detective Conan*, *Infinity Castle*, *Spirited Away*).
   - Uncorroborated anime-database matches against live-action entries (*Tomodachi Game*) remain rejected (`anime_live_action_conflict`).
3. **Promo Filter & Blank-Poster Prevention (`src/artwork/rank.ts`, `src/routes/artwork.ts`):**
   - Penalizes low-confidence TMDB `"No Language"` (`null`) uploads (`0` votes -> `-65`; `< 3` votes or `< 3.5` average -> `-55`) so mis-tagged IMAX/theatrical announcement banners do not beat community-validated key art, while high-confidence clean textless covers (`>= 4` votes and `>= 4.5` avg, e.g. *FMA Brotherhood*) still win cleanly.
   - When `uoa=1` (titled original art) is set, titled languages strictly outrank `null` textless art (`110/90/80/60` vs `25`).
   - If a portrait request selects a textless image (`isTextless: true`) and either zero logos exist (`no_logo`), logo download fails, `env.IMAGES` is absent, quota is `>= 85%`, or `.draw()` composition throws, UnifiedPoster automatically promotes the best `isTextless === false` titled poster (`swapToTitledFallback`)—preventing unlabelled blank covers. Only when zero titled covers AND zero logos exist (e.g. a brand-new teaser) does it serve the clean logo-less cover.
4. **Crest & Wide Logo Engine (`src/logos/`):**
   - Enforces title logos only (rejects studio/network/SVG badges), smooths aspect scoring for `1.0:1+` crest/emblem logos alongside horizontal wordmarks, weights community votes (`voteAverage * 4` + `+12` for voted logos), prevents double-texting on already-titled posters, and preserves alpha PNG/WebP on `/logo`.
5. **Episode Stills Parity (`src/artwork/thumbnails.ts`, `src/artwork/resolve.ts`, `src/routes/thumbnail.ts`):**
   - Mirrors `UNI-Metadata-Sync` and `NuvioWebEnhanced`'s `PLACEHOLDER_EPISODE_THUMBNAIL` filter (`/missing/`, `missing*.png`, `missing_thumbnail`, `no_thumbnail`, `no_image.*`, `placeholder_thumbnail`) before looking up `still` candidates.
   - Gated strictly to `profile.shape === "thumbnail"` (`0` episode calls on `/poster`, `/landscape`, `/logo`), resolves episode stills across TMDB (omitted-season Season 1 fallback and multi-season absolute episode mapping), TVDB (`/episodes/official` + `/episodes/absolute` when not a sequel), and Kitsu (`/anime/{id}/episodes` on `media.kitsu.io`), returning `404` by default or opt-in series backdrop / slate PNG via `?backdrop_fallback=1` or `?placeholder=1`.

## 3. Multi-Layer Cache, Freshness & Shared Quota Protection

- **Freshness Windows (`src/cache/refresh.ts`):**
  - **Upcoming / Current-Year Releases (`isRecentOrUpcoming`):** `1 h` edge / `6 h` SWR / `12 h` R2 refresh + `5 min` (`300 s`) miss TTL so newly published release artwork lands promptly.
  - **Rated / Ongoing Titles:** `6 h` edge / `24 h` SWR / `3 d` R2 refresh.
  - **Catalog / Archive Titles:** `24 h` edge / `7 d` SWR / `30 d` R2 retention.
- **Quota Admission (`src/resources/`):** `70%` pauses optional background warming; `85%` skips decorative badges (`allowOverlays: false`); `95%` rejects nonessential new transforms; `100%` serves edge/LKG/fallback only while reserving `90%` (`90,000/day`) Workers headroom for `UNI-Metadata-Sync`.
