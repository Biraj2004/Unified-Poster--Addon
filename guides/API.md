# HTTP API & Templates

## Endpoints

| Route | Method | Auth | Purpose |
|---|---|---|---|
| `/` | `GET` | Public | Static configuration & preview UI |
| `/api/health` | `GET` | Public | Version, renderer compatibility, binding & budget summary |
| `/api/setup` | `POST` | Same-Origin | Seals optional user keys + preset into `up1.` token |
| `/api/diagnostics` | `GET` | `ADMIN_TOKEN` | Isolate usage snapshot & quota tier |
| `/poc/render` | `GET` | `ADMIN_TOKEN` | Stage 1 Images binding diagnostic render |
| `/poster`, `/artwork` | `GET, HEAD, OPTIONS` | Optional `up1.` / `sig` | Portrait (`2:3`) or landscape (`16:9`) rendered artwork |
| `/logo` | `GET, HEAD, OPTIONS` | Optional `up1.` / `sig` | Transparent standalone title logo (`image/png` or `image/webp`) |
| `/thumbnail` | `GET, HEAD, OPTIONS` | Optional `up1.` / `sig` | On-demand 16:9 episode thumbnail with verified filler/rating overlay |

## Ready-to-Copy URL Templates

- **UnifiedMeta:** `https://<host>/poster?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&shape={shape}`
- **AIOMetadata / Nuvio:** `https://<host>/poster?tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&stremio_id={id}&type={type}&shape={shape}`
- **Standalone Logo:** `https://<host>/logo?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}`
- **Episode Thumbnail:** `https://<host>/thumbnail?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&season={season}&episode={episode}`

## Shape Contract

- `shape=poster` (or `portrait`, `regular`, or unreplaced `{shape}`): `2:3` portrait (`300x450`, `500x750`, `600x900`).
- `shape=landscape` (or `backdrop`, `wide`): `16:9` landscape (`320x180`, `640x360`, `960x540`).
- `shape=logo`: transparent standalone title logo (`image/png` or `image/webp`, never flattened to JPEG; `/poster?shape=logo` and `/artwork?shape=logo` delegate to `/logo`).
- `shape=square`: Returns HTTP `400` (`unsupported_shape`) so Nuvio/UnifiedMeta retain native square artwork cleanly.
