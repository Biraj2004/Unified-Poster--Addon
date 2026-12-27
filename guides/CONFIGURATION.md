# Configuration, API & Posters+ Baseline Reference

## HTTP Endpoints

| Route | Method | Auth | Purpose |
|---|---|---|---|
| `/` | `GET` | Public | Static configurator & live search preview (`docs/`) |
| `/api/health` | `GET` | Public | Version, renderer compat, bindings & budget summary |
| `/api/search` | `GET` | Public (rate-limited) | Search TMDB (via key/`x-tmdb-key`), Kitsu & Cinemeta for live preview |
| `/api/setup` | `POST` | Same-Origin | Seals user API keys + profile query into AES-256-GCM `up1.` token |
| `/api/diagnostics` | `GET` | `ADMIN_TOKEN` | Isolate usage snapshot & quota tier |
| `/poster`, `/artwork` | `GET, HEAD, OPTIONS` | Optional `up1.` / `sig` | `2:3` portrait (`poster`, `regular`) or `16:9` landscape (`landscape`, `wide`); `shape=logo` delegates to `/logo` |
| `/logo` | `GET, HEAD, OPTIONS` | Optional `up1.` / `sig` | Transparent standalone title logo (`image/png` or `image/webp`, never JPEG) |
| `/thumbnail` | `GET, HEAD, OPTIONS` | Optional `up1.` / `sig` | On-demand `16:9` episode still with verified filler/canon & rating overlays |

## Ready-to-Copy Client URL Templates

- **UnifiedMeta Global URL ([hosted gateway](https://uni-metadata-sync.newkid.workers.dev/)):**  
  `https://<worker-host>/poster?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&shape={shape}`
- **AIOMetadata ([MidnightIgnite](https://aiometadatafortheweebs.midnightignite.me/configure/)) / [Dupur Matinee](https://dupur-matinee.newkid.workers.dev/) / Nuvio Global URL (Returns `404` on True Miss so Backup Failover Runs; add `&placeholder=1` for Slate PNG):**  
  `https://<worker-host>/poster?tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&stremio_id={id}&type={type}&shape={shape}`
- **Optional Standalone Logo URL (only if a client requires a separate logo-only endpoint):**  
  `https://<worker-host>/logo?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}`
- **Optional Episode Thumbnail URL:**  
  `https://<worker-host>/thumbnail?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&season={season}&episode={episode}`

> `<worker-host>` is your own deployed Cloudflare Worker domain (for example `unifiedposter.<account>.workers.dev`). When browsing the static GitHub Pages configurator, paste your Worker URL into **Worker Base URL**; when browsing directly on your Worker domain, it is auto-detected.  
> Note: `shape=square` intentionally returns HTTP `400 unsupported_shape` so Nuvio and UnifiedMeta retain native square artwork untouched.

---

## Render Query Parameters (`src/config/normalize.ts`)

| Query Parameter | Short Alias | Default | Accepted Values | Notes |
|---|---|---|---|---|
| `shape` | — | `poster` | `poster`, `portrait`, `regular`, `{shape}`, `landscape`, `backdrop`, `wide`, `thumbnail`, `episode`, `logo` | `square` returns HTTP `400 unsupported_shape`. `shape=logo` delegates to transparent standalone logo handling. |
| `preset` | — | `standard` | `compact`, `standard`, `large` | `300x450`/`500x750`/`600x900` portrait; `320x180`/`640x360`/`960x540` landscape; `320x180`/`480x270`/`640x360` thumbnail. |
| `fmt` / `format` | — | `webp` | `webp`, `jpeg`, `jpg`, `png` | Standalone `/logo` forces `image/png` or `image/webp` (never JPEG). |
| `q` | — | `82` | `40`–`95` | Output quality clamped safely. |
| `logo_priority` | `lp` | `native_if_original,native,english,original` | Comma-separated `native_if_original`, `native`, `english`, `original`, `neutral`, `art` | `text` tokens are skipped (`continue`) so clean artwork is never replaced with generated text, while later valid steps still apply. |
| `logo_fit` | `lfit` | `optical` | `optical`, `box` | Optical sublinear scaling vs bounding-box contain fit. |
| `logo_shadow` | `lsh` | `soft` | `off`, `soft`, `strong` | Enables localized backdrop scrim when artwork brightness allows. |
| `logo_max_w_ratio` | `lmwr` | `0.76` | `0.25`–`0.95` | Maximum title-logo width share on portrait posters. |
| `logo_max_h_ratio` | `lmhr` | `0.22` | `0.08`–`0.45` | Maximum title-logo height share on portrait posters. |
| `logo_bottom_ratio` | `lbr` | `0.07` | `0.02`–`0.25` | Distance from bottom canvas edge to logo baseline. |
| `logo_bottom_anchor` | `lba` | `true` | `1`/`true`, `0`/`false` | Anchors bottom edge (`true`) or vertically centers in bottom zone (`false`). |
| `rating_display_mode` | `rdm` | `0` (`false`) | `0`/`off` or enabled | Toggles rating badge pill on portrait posters. |
| `landscape_sash_mode` | `_sm` | enabled (`true`) | `hidden`/`off` or enabled | Controls rating pill visibility on landscape frames. |
| `badge_pos` | `bp` | `top_left` | `top_left`, `top_right`, `bottom_left`, `bottom_right`, `hidden` | Preferred rating pill placement (collision fallback moves to free corner). |
| `poster_source_anime` | `psa` | `tvdb` | `tvdb`, `tmdb`, `fanart`, `native` | Anime poster source preference when season identity is verified. |
| `anime_provider_art` | `apa` | `tvdb` | `tvdb`, `tmdb`, `fanart`, `native` | Anime backdrop/logo provider preference. |
| `use_original_art` | `uoa` | `0` (`false`) | `1`/`true`, `0`/`false` | Default `0` picks verified community-voted textless art + transparent title logo overlay (with automatic swap to titled art if textless/logo fails). Set `1` to keep official titled original-language portrait posters strictly above blank textless uploads without logo overlay. |
| `placeholder` | — | `0` (`false`) | `1`/`true`, `0`/`false` | Omit (`0`) for UnifiedMeta/AIOMetadata so HTTP `404` triggers their native/backup poster/thumbnail failover; set `1` on standalone direct URLs to return a compact dark-slate PNG when zero upstream artwork exists anywhere (`5 min` TTL, `0` Images transforms). |
| `backdrop_fallback` | `fb_backdrop` | `0` (`false`) | `1`/`true`, `0`/`false` | `/thumbnail` only: opt in to use a verified series backdrop/banner crop when an episode still is missing everywhere; defaults to `0` (`404 thumbnail_still_unavailable` unless `?placeholder=1` is set). |
| `original_labels` | `ol` | `en` | ISO-639-1 (`en`, `bn`, `ja`, `hi`, ...) | Preferred localized output language. |
| `mw` / `tw` | — | `lb:.99,tk:.01` / `tk:.8,rt:.2` | `<src>:<weight>,...` | Movie & TV weighted rating formulas (`src/enrichment/ratings.ts`). Included in cache key digest. |

---

## Posters+ Baseline Mapping

Evaluated against `PostersPlus` (`dev @ 86fc1e8e8e29d566df7eb1d16e421e09500e7003`) and the baseline profile parameters:

| Baseline Parameter | Posters+ Intent | UnifiedPoster Status | Mapping Details |
|---|---|---|---|
| `pc=stremio_tv_nuvio` | Preset bundle name | **Improved / Modularized** | Replaced monolithic preset code with explicit composable parameters + `preset=compact|standard|large`. |
| `tg=off` | Disable trending/release-tag sash | **Exact Default** | Optional speculative badges are omitted by default. |
| `bgr=off` | Disable background rating pill on portrait | **Exact (`rdm=0`)** | `portraitShowRating` defaults to `false`. |
| `sm=hidden`, `_sm=sash` | Portrait badge hidden, landscape sash | **Approximate** | `landscapeShowBadge` enables bounded pill on landscape (`_sm=hidden` disables). |
| `bp=top_left` | Top-left badge corner | **Exact** | `badge_pos`/`bp` defaults to `top_left` with collision fallback. |
| `fti=1` | Fast text/image handling | **Improved** | Bounded timeouts (`2.2–2.6 s` per provider, `4.2 s` total budget) replace `fti` flag. |
| `mw=lb:.99,tk:.01`, `tw=tk:.8,rt:.2` | Letterboxd/Trakt movie & Trakt/RT series weights | **Exact** | Parsed identically by `parseWeightSpec`; missing sources are excluded rather than averaged as zero. |
| `rdm=0` | Portrait rating display mode off | **Exact** | `rdm` alias maps `0`/`off` -> `false`. |
| `uoa=1` | Prefer original-language artwork | **Configurable (`uoa=0` Default)** | Set `use_original_art`/`uoa=1` if you want original titled portrait posters without overlaid logos; default `uoa=0` unlocks clean textless art + optical logo composition while marking titled/fallback posters `isTextless: false` to prevent double logos. |
| `psa=tvdb`, `apa=tvdb` | Prefer TVDB for anime artwork | **Improved** | `tvdb` default honored for Series 1 & matched seasons, but exact native season/cour art outranks ambiguous TVDB series art. |
| `lp=native_if_original,native,english,original` | Dynamic logo language fallback chain | **Exact + Improved** | Exact 4-step priority resolution plus safe language-neutral fallback; `text` tokens skipped without dropping trailing steps. |
| `fbs=photoreal` | Backdrop fallback style | **Unsupported / Excluded** | AI/synthetic backdrop generation intentionally excluded to uphold zero-AI, identity-first guarantees. |
| `lmwr=0.76`, `lmhr=0.22`, `lbr=0.07`, `lba=1` | Logo max width/height ratio, bottom margin, bottom anchor | **Exact** | Preserved identically in `DEFAULT_RENDER_PROFILE` and clamped safely inside `subjectSafeZone`. |
| `lsh=soft`, `lfit=optical` | Soft shadow treatment & optical logo sizing | **Exact / Adapted** | Optical fourth-root ink sizing; soft contrast uses bottom gradient / localized scrim PNG overlays in `env.IMAGES`. |
| `cg=0`, `afs=0`, `bdm=0` | Disable card gradient, anime font stylization, extra badge mode | **Excluded / Default Off** | Avoids visual clutter and font-loading CPU costs on Workers Free. |
| `ol=en` | Output language for localized metadata/logos | **Exact** | `outputLanguage` defaults to `"en"` via `ol`. |
