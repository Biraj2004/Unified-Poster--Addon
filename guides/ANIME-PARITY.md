# Anime & Episode Parity

## Design Principles

Anime is treated as a first-class content model (`src/identity/`), never collapsed onto parent western TV series rules:

1. **Separated Coordinate Dimensions:** `CanonicalContentIdentity` keeps `nativeNamespace`, `nativeId`, `contentType` (`movie` | `series`), `contentKind` (`anime_series` | `anime_movie` | `ova` | `ona` | `special` | `compilation` | `series` | `movie`), `franchiseKey`, `titleKey`, `seasonNumber`, `courNumber`, and `episode` distinct.
2. **Bare ID Rejection:** Bare ambiguous numeric IDs (`"1396"`, `"244"`) and unreplaced template literals (`"{tmdb_id?}"`) return missing identity rather than guessing a namespace.
3. **Season & Split-Cour Specificity:**
   - Season 1 (`Bleach`, `kitsu:244`, `tvdb:74796:1`) and later cours (`TYBW Part 1`, `kitsu:43078`, `tvdb:74796:17`, and `TYBW Part 2`, `kitsu:46903`, `tvdbEpisodeOffset: 13`) generate distinct `titleKey` and `lkgKey` cache identities.
   - When `analyzeAnimeScope` determines `requiresSeasonArtwork` (`season > 1`, `tvdbEpisodeOffset > 0`, `ova`, `ona`, `special`), `resolveArtworkForIdentity` drops generic series-level posters/backdrops if season-specific artwork is available.
4. **Bidirectional Collision Guards (`src/identity/validate.ts`):**
   - `anime_live_action_conflict`: Rejects cross-matching anime (`isAnime: true`) and live-action adaptations (`isAnime: false`, inferred e.g. from TMDB genres lacking genre `16`) in both directions.
   - `type_mismatch`: Prevents `movie` vs `series` collapses (e.g. Demon Slayer *Mugen Train* movie `tmdb:635302` vs TV recut arc).
   - `special_collapse_blocked`: Blocks Series Season 1 artwork from overwriting OVAs/ONAs/specials/compilations.
   - `imdb_conflict`, `tmdb_conflict`, `tvdb_conflict`: Rejects candidates with conflicting verified IDs.
   - `year_conflict` / `date_conflict`: Enforces `±1 year` / `±14 days` alignment, waiving parent-series release year drift **only** for verified `tvdb`/`tmdb` Season 2+ entries matching the expected parent `tvdbId` or `tmdbId`.
5. **On-Demand Episode Thumbnails (`src/routes/thumbnail.ts`, `src/artwork/thumbnails.ts`):**
   - Renders `16:9` stills on demand (from `still=`, provider TMDB episode stills, or allowlisted `fb=`) with verified manga-canon, anime-canon, filler, mixed, or recap pills (`fill=`) and optional episode ratings (`ep_rating=`).
   - Never infers canon/filler classification from episode numbers or titles when verified flags are absent.
   - Preserves native playback IDs cleanly.

## Built-in Verified Crosswalk (`src/identity/mappings.ts`)

`DEFAULT_ANIME_CROSSWALK` provides zero-bundle-bloat curated records for core regression franchises (Tomodachi Game, Bleach S1 / TYBW Part 1 & Part 2, Black Clover, One Piece + Strong World + 3D2Y, Demon Slayer Mugen Train / S2 / S3, Jujutsu Kaisen & JJK 0, Fullmetal Alchemist 2003 & Brotherhood), wired directly into `/poster`, `/artwork`, `/logo`, and `/thumbnail`. External multi-megabyte community lists lacking clear root licenses remain excluded from redistribution (`guides/RESEARCH.md`).
