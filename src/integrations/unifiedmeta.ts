import type { CanonicalContentIdentity } from "../identity/types.ts";
import { resolveBaseIdentity } from "../identity/resolve.ts";

/**
 * Extracts canonical identity from UnifiedMeta / AIOMetadata template query parameters
 * while keeping playback IDs and upstream metadata untouched.
 */
export function parseIntegrationIdentityParams(params: URLSearchParams): CanonicalContentIdentity | undefined {
  return resolveBaseIdentity({
    id: params.get("id") || params.get("stremio_id"),
    type: params.get("type") ?? "movie",
    imdbId: params.get("imdb_id"),
    tmdbId: params.get("tmdb_id"),
    tvdbId: params.get("tvdb_id"),
    kitsuId: params.get("kitsu_id"),
    anilistId: params.get("anilist_id"),
    malId: params.get("mal_id"),
    anidbId: params.get("anidb_id"),
    season: params.has("season") ? Number(params.get("season")) : undefined,
    episode: params.has("episode") ? Number(params.get("episode")) : undefined,
  });
}
