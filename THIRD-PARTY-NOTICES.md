# Third-Party Notices and Licensing

UnifiedPoster is licensed under **AGPL-3.0-or-later** (`LICENSE`).

> **Public Data & Non-Ownership Disclaimer:** All media titles, IDs, ratings, posters, backdrops, logos, and episode stills processed by UnifiedPoster originate exclusively from publicly available third-party databases (**TMDB, TVDB, Fanart.tv, Kitsu, AniList, MDBList**) and are not owned, created, or claimed by the developer (`Biraj Sarkar` / `@Biraj2004`).

## Referenced Upstream Projects and Datasets

| Project / Dataset | Pinned Revision | License | How Used in UnifiedPoster |
|---|---|---|---|
| [UmbraProjects/PostersPlus](https://github.com/UmbraProjects/PostersPlus) (`dev`) | `86fc1e8e8e29d566df7eb1d16e421e09500e7003` | AGPL-3.0 | Reference for logo priority semantics, optical logo fitting math, anime ID/season resolution, rating weighting & normalization, and URL baseline parameters |
| [Eful97/Pictorium](https://github.com/Eful97/Pictorium) (`master`) | `e411f52ea757b8c0f2a40d78dfc4342c28ff3998` | AGPL-3.0 + Section 7(b) `NOTICE` | Reference for Workers Caching two-entrypoint gateway pattern, anime ID ambiguity handling, logo aspect-scale curve, layout anchoring, and episode thumbnail filler contract |
| [Biraj2004/UNI-Metadata-Sync](https://github.com/Biraj2004/UNI-Metadata-Sync) (`main`) | `d2d8e07d1efa6b2aaec877e6817170911361be33` | AGPL-3.0-or-later | Reference for HMAC-SHA-256 `/poster` signing, SSRF & redirect fail-closed validation, placeholder digest verification, and anime cross-route identity rules |
| [NuvioMedia/NuvioMobile](https://github.com/NuvioMedia/NuvioMobile) (`cmp-rewrite`) | `ad952c8aa101f850ea2b9aaaa21407067e595235` | GPL-3.0 | Client contract verification (`CustomPosterUrlResolver`, `CustomPosterFallbackInterceptor`, Coil 3 HTTP `CacheControlCacheStrategy`) |
| [Biraj2004/nuvio-web-enhanced](https://github.com/Biraj2004/nuvio-web-enhanced) (`main`) | `650ef0fd17e206abbe875ea63d4d3752d5626092` | Project repo | Web client image rendering, landscape/portrait ratios, episode thumbnails, and detail logo verification |
| [cedya77/aiometadata](https://github.com/cedya77/aiometadata) (`dev`) | `f321aa76b06b442d2882a634afbed93294d74df3` | AGPL-3.0 / FSL-1.1-ALv2 | Protocol & URL template placeholder reference |
| [atharvkharbade/anisync-addon](https://github.com/atharvkharbade/anisync-addon) (`main`) | `d9c3275e19a7750217f8fb49b387a5ed270774c1` | MIT | Protocol & Kitsu anime identity compatibility reference |
| [Stremio/stremio-addon-sdk](https://github.com/Stremio/stremio-addon-sdk) (`master`) | `7df8b5c0b65e6c475ea053a392543bd36887bcb7` | MIT | Stremio meta/catalog image contract reference |
| [Kometa-Team/Anime-IDs](https://github.com/Kometa-Team/Anime-IDs) (`master`) | `ca5b557f89906f46aa2a87054ad4f5a3257b6d4a` | MIT | Licensed anime ID crosswalk reference (with `tvdb_season` and `tvdb_epoffset`) |
| [Fribb/anime-lists](https://github.com/Fribb/anime-lists) (`master`) | `e16607d1ebd757222d8368ff7b91bbfb4c03945a` | No root `LICENSE` file (`NONE`) | Studied for schema/coverage caveats (e.g., TYBW collapsing onto parent TMDB/IMDb IDs); NOT bundled verbatim due to missing license |
| [Anime-Lists/anime-lists](https://github.com/Anime-Lists/anime-lists) (`master`) | `1923512762886da335e2ca39adfa19e624f76a5e` | No root `LICENSE` file (`NONE`) | Studied for AniDB-to-TVDB season/offset XML semantics; NOT bundled verbatim due to missing license |
| [Manami-project/anime-offline-database](https://github.com/Manami-project/anime-offline-database) (`master`) | `96da26358c8e599a9c076818aee247c68cb69401` | ODbL-1.0 / DbCL-1.0 | Studied for title-level media format metadata; NOT bundled in Worker |

## Runtime Dependencies

Production Worker runtime keeps third-party dependencies minimal (zero heavy image/rendering npm packages; relies on Web Platform APIs and Cloudflare Worker bindings).
