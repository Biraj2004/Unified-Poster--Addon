# System Architecture, Anime Parity & Caching

## 1. Request & Multi-Layer Cache Flow

```mermaid
flowchart TD
  Client["Stremio / Nuvio / UnifiedMeta"] --> Gateway["Default Worker Gateway"]
  Gateway -->|"Private up1. / sig / auth"| Isolated["Isolated Handler (Private Cache)"]
  Gateway -->|"Public canonical query URL"| EdgeTier["ArtworkCacheTier (Workers Caching)"]
  EdgeTier -->|"L1 Hit"| Client
  Isolated --> R2Check{"L2 R2 Persistent Hit?"}
  EdgeTier -->|"L1 Miss"| R2Check
  R2Check -->|"ETag matches If-None-Match"| NotMod["HTTP 304 Not Modified (0 B body)"]
  R2Check -->|"Fresh R2 stream"| StreamR2["Stream R2 Object + Populate L1 GET"]
  R2Check -->|"Miss / Stale"| Admission["Quota Admission (70/85/95/100%) + Coalesce"]
  Admission -->|"Over Quota / Error"| LKG{"L3 LKG in R2?"}
  LKG -->|"Yes"| ReturnLKG["Serve Preset-Scoped LKG"]
  LKG -->|"No"| SafeFB["Trusted CDN 302 or 404/503 (0 ms Meta Delay)"]
  Admission -->|"Admitted"| Resolve["Crosswalk + Bounded Providers"]
  Resolve --> Render["env.IMAGES (.transform + scrim + optical logo + badge)"]
  Render --> Persist["Write R2 + LKG -> Return WebP/PNG"]
```

## 2. Core Engineering Modules

- **Canonical Identity & Anime Parity (`src/identity/`):** Separates `imdb`, `tmdb`, `tvdb`, `kitsu`, `anilist`, `mal`, `anidb`, `movie` vs `series`, seasons, split cours (`tvdbSeason`, `tvdbEpisodeOffset`), OVAs/ONAs/specials, and compilations. Rejects bare numeric IDs (`"244"`) and blocks `type_mismatch`, bidirectional `anime_live_action_conflict`, `imdb_conflict`/`tmdb_conflict`/`tvdb_conflict`, `special_collapse_blocked`, and uncorroborated `year_conflict`/`date_conflict`.
- **Logo Engine (`src/logos/`, `src/render/compose.ts`):** Enforces `TITLE_LOGO_CATEGORIES` only (rejects studio/network logos and `.svg` URLs), evaluates `native_if_original,native,english,original` with `"neutral"` fallback, avoids double-text on already-titled covers, uses `env.IMAGES.info()` dimensions when Fanart.tv omits sizes, fits optically (`2.5x` tiny-logo upscale cap), clamps below upper-center `subjectSafeZone`, resolves badge collisions by priority corner, and forces alpha-preserving PNG/WebP on `/logo` and `?shape=logo`.
- **Freshness Windows (`src/cache/refresh.ts`):**
  - **Upcoming / Current-Year Releases (`isRecentOrUpcoming`):** `1 h` edge / `6 h` SWR / `12 h` R2 refresh + `60 s` `404` / `300 s` `302` fallback TTL so release-day art updates without delay.
  - **Rated / Ongoing Titles:** `6 h` edge / `24 h` SWR / `3 d` R2 refresh.
  - **Catalog / Archive Titles:** `24 h` edge / `7 d` SWR / `30 d` R2 retention.
- **Quota Protection (`src/resources/`):** `70%` pauses warming, `85%` omits optional badges while preserving title logos, `95%` rejects nonessential new transforms, `100%` serves cache/LKG/fallback only.
