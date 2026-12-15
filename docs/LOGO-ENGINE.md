# Logo Engine Architecture

## Selection Pipeline (`src/logos/`)

1. **Identity & Category Validation (`src/logos/validate.ts`):**
   - Strictly restricts overlays to `TITLE_LOGO_CATEGORIES` (`title`, `season_title`, `original_title`, `localized_title`).
   - Rejects `studio`, `production`, `network`, `streaming`, `rating_source`, `award`, `format_badge`, `.svg` URLs on raster pipelines, wrong-season logos, degenerate dimensions (`< 16x8`), and extreme aspect ratios (`< 0.1` or `> 25`).
2. **Language Priority (`src/logos/rank.ts`):**
   - Resolves dynamic steps from `logoPriority` (`native_if_original, native, english, original` by default) using enriched `originalLanguage` from provider responses.
   - Falls back to language-neutral (`null`) logos cleanly at lower rank (`150` vs `400–1000` for explicit language matches) so international/anime titles retain clean logos when preferred languages are absent, while honoring explicit `art` cutoffs to keep raw artwork clean.
   - Never generates substitute text overlays when no logo matches or artwork already contains baked-in title text (`!selectedArtwork.isTextless && selectedArtwork.language !== null`).
3. **Bounds & Optical Fitting (`src/logos/bounds.ts`):**
   - Uses tight visible ink bounds (`analyzeRgbaLogoBounds` for RGBA buffers, `boundsFromMetadata` when metadata gives dimensions, `env.IMAGES.info()` zero-cost probing when Fanart.tv omits dimensions, or conservative `400x140` fallback).
   - Caps tiny-logo upscaling (`<= 2.5x`) regardless of whether bounds are pixel-measured or metadata-derived, preventing blurry low-res logos.
   - Optical fourth-root ink sizing balances visual weight across wide banner logos and compact stacked logos.
4. **Collision-Safe Composition (`src/logos/layout.ts`, `src/render/compose.ts`):**
   - Clamps portrait logos outside the upper-center face/subject safe zone when bottom margin space permits.
   - Reserves rectangles in strict priority order: `titleLogo` -> `infoLine` (landscape) -> `ratingBadge` (relocates across corners on overlap) -> `seasonBadge` (omitted cleanly if no free corner inside safe margins).
   - Applies lightweight static RGBA PNG scrims (`bottom_gradient` or `localized_scrim` behind the logo) without full-frame pixel loops.
   - Note: Quota tier `85%` (`foreground_only`) omits optional `ratingBadge`/`seasonBadge` while preserving the core title logo (`allowOverlays` removes optional badges only, never stripping identity logos).
5. **Standalone Transparent Output (`/logo` & `?shape=logo`):**
   - Forces alpha-preserving `image/png` or `image/webp` (ignoring `?fmt=jpeg`), `fit: "contain"`, L1/L2 caching, single-isolate coalescing, and independent `shape=logo` cache keys.
