# Configuration Reference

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
| `use_original_art` | `uoa` | `1` (`true`) | `1`/`true`, `0`/`false` | Preserves original-language posters over English replacements. |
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
| `uoa=1` | Prefer original-language artwork | **Exact** | `use_original_art`/`uoa` defaults to `true`. |
| `psa=tvdb`, `apa=tvdb` | Prefer TVDB for anime artwork | **Improved** | `tvdb` default honored for Series 1 & matched seasons, but exact native season/cour art outranks ambiguous TVDB series art. |
| `lp=native_if_original,native,english,original` | Dynamic logo language fallback chain | **Exact + Improved** | Exact 4-step priority resolution plus safe language-neutral fallback; `text` tokens skipped without dropping trailing steps. |
| `fbs=photoreal` | Backdrop fallback style | **Unsupported / Excluded** | AI/synthetic backdrop generation intentionally excluded to uphold zero-AI, identity-first guarantees. |
| `lmwr=0.76`, `lmhr=0.22`, `lbr=0.07`, `lba=1` | Logo max width/height ratio, bottom margin, bottom anchor | **Exact** | Preserved identically in `DEFAULT_RENDER_PROFILE` and clamped safely inside `subjectSafeZone`. |
| `lsh=soft`, `lfit=optical` | Soft shadow treatment & optical logo sizing | **Exact / Adapted** | Optical fourth-root ink sizing; soft contrast uses bottom gradient / localized scrim PNG overlays in `env.IMAGES`. |
| `cg=0`, `afs=0`, `bdm=0` | Disable card gradient, anime font stylization, extra badge mode | **Excluded / Default Off** | Avoids visual clutter and font-loading CPU costs on Workers Free. |
| `ol=en` | Output language for localized metadata/logos | **Exact** | `outputLanguage` defaults to `"en"` via `ol`. |
