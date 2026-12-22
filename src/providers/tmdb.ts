import { fetchBoundedJson, type UpstreamFetch } from "../shared/http.ts";
import type { ArtworkCandidate, NormalizedProviderTitleData, ProviderResult } from "./types.ts";

const TMDB_API_BASE = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";

interface TmdbImageRow {
  readonly file_path?: string;
  readonly iso_639_1?: string | null;
  readonly width?: number;
  readonly height?: number;
  readonly vote_average?: number;
  readonly vote_count?: number;
}

interface TmdbDetailsResponse {
  readonly id?: number;
  readonly title?: string;
  readonly original_title?: string;
  readonly name?: string;
  readonly original_name?: string;
  readonly original_language?: string;
  readonly release_date?: string;
  readonly first_air_date?: string;
  readonly vote_average?: number;
  readonly genres?: readonly { readonly id?: number }[];
  readonly external_ids?: {
    readonly imdb_id?: string | null;
    readonly tvdb_id?: number | null;
  };
  readonly seasons?: ReadonlyArray<{
    readonly season_number?: number;
    readonly air_date?: string | null;
    readonly episode_count?: number;
  }>;
  readonly images?: {
    readonly posters?: readonly TmdbImageRow[];
    readonly backdrops?: readonly TmdbImageRow[];
    readonly logos?: readonly TmdbImageRow[];
  };
}

function mapTmdbRows(
  rows: readonly TmdbImageRow[] | undefined,
  kind: "poster" | "backdrop" | "logo",
  sizeSegment: string,
  seasonNumber?: number,
): ArtworkCandidate[] {
  if (!rows) return [];
  const out: ArtworkCandidate[] = [];
  for (const row of rows) {
    if (!row.file_path || !row.file_path.startsWith("/")) continue;
    // Skip SVG logos on raster pipeline unless explicitly handled; TMDB supplies PNG originals too.
    if (kind === "logo" && row.file_path.toLowerCase().endsWith(".svg")) continue;
    out.push({
      source: "tmdb",
      kind,
      url: `${TMDB_IMAGE_BASE}/${sizeSegment}${row.file_path}`,
      language: row.iso_639_1 ?? null,
      isTextless: row.iso_639_1 === null || row.iso_639_1 === "",
      isSeasonSpecific: seasonNumber !== undefined,
      seasonNumber,
      width: row.width,
      height: row.height,
      voteAverage: row.vote_average,
      voteCount: row.vote_count,
      titleIdentityVerified: true,
    });
  }
  return out;
}

export async function findTmdbByImdb(
  fetchFn: UpstreamFetch,
  apiKey: string | undefined,
  imdbId: string,
  expectedType: "movie" | "series",
  signal?: AbortSignal,
): Promise<ProviderResult<{ readonly tmdbId: number; readonly mediaType: "movie" | "series" }>> {
  if (!apiKey) return { status: "skipped" };
  const url = new URL(`${TMDB_API_BASE}/find/${encodeURIComponent(imdbId)}`);
  url.searchParams.set("external_source", "imdb_id");
  url.searchParams.set("api_key", apiKey);

  const res = await fetchBoundedJson<{
    movie_results?: Array<{ id?: number }>;
    tv_results?: Array<{ id?: number }>;
  }>(fetchFn, url, { timeoutMs: 2000, retries: 1, signal });

  if (!res.ok) {
    return { status: res.status, retryAfterSec: res.retryAfterSec };
  }
  const hit =
    expectedType === "movie"
      ? res.data.movie_results?.[0]?.id
      : res.data.tv_results?.[0]?.id;
  if (!hit || !Number.isSafeInteger(hit) || hit <= 0) {
    return { status: "not_found" };
  }
  return { status: "ok", data: { tmdbId: hit, mediaType: expectedType } };
}

export async function findTmdbByTvdb(
  fetchFn: UpstreamFetch,
  apiKey: string | undefined,
  tvdbId: number,
  expectedType: "movie" | "series",
  signal?: AbortSignal,
): Promise<ProviderResult<{ readonly tmdbId: number; readonly mediaType: "movie" | "series" }>> {
  if (!apiKey || expectedType !== "series") return { status: "skipped" };
  const url = new URL(`${TMDB_API_BASE}/find/${encodeURIComponent(String(tvdbId))}`);
  url.searchParams.set("external_source", "tvdb_id");
  url.searchParams.set("api_key", apiKey);

  const res = await fetchBoundedJson<{
    tv_results?: Array<{ id?: number }>;
  }>(fetchFn, url, { timeoutMs: 2000, retries: 1, signal });

  if (!res.ok) {
    return { status: res.status, retryAfterSec: res.retryAfterSec };
  }
  const hit = res.data.tv_results?.[0]?.id;
  if (!hit || !Number.isSafeInteger(hit) || hit <= 0) {
    return { status: "not_found" };
  }
  return { status: "ok", data: { tmdbId: hit, mediaType: "series" } };
}

/**
 * Maps an absolute episode number to a TMDB `(seasonNumber, episodeNumber)` pair
 * when a multi-season series is queried without an explicit season (e.g. `kitsu:<id>:<ep>`).
 */
export function resolveTmdbEpisodeCoordinates(
  seasons: TmdbDetailsResponse["seasons"],
  explicitSeason: number | undefined,
  episodeNumber: number,
  allowSeason1Fallback: boolean,
): { readonly seasonNumber: number; readonly episodeNumber: number } | undefined {
  if (explicitSeason !== undefined) {
    return { seasonNumber: explicitSeason, episodeNumber };
  }
  if (!allowSeason1Fallback) return undefined;

  if (Array.isArray(seasons)) {
    const regularSeasons = seasons
      .filter(
        (s): s is { readonly season_number: number; readonly episode_count: number } =>
          typeof s.season_number === "number" &&
          s.season_number >= 1 &&
          typeof s.episode_count === "number" &&
          s.episode_count > 0,
      )
      .sort((a, b) => a.season_number - b.season_number);

    if (regularSeasons.length > 1 && (regularSeasons[0]?.episode_count ?? 0) < episodeNumber) {
      let remaining = episodeNumber;
      for (const s of regularSeasons) {
        if (remaining <= s.episode_count) {
          return { seasonNumber: s.season_number, episodeNumber: remaining };
        }
        remaining -= s.episode_count;
      }
    }
  }

  return { seasonNumber: 1, episodeNumber };
}

export async function fetchTmdbEpisodeStills(
  fetchFn: UpstreamFetch,
  apiKey: string,
  tmdbId: number,
  seasonNumber: number,
  episodeNumber: number,
  signal?: AbortSignal,
): Promise<ArtworkCandidate[]> {
  const epUrl = new URL(
    `${TMDB_API_BASE}/tv/${tmdbId}/season/${seasonNumber}/episode/${episodeNumber}/images`,
  );
  epUrl.searchParams.set("api_key", apiKey);
  const epRes = await fetchBoundedJson<{ stills?: readonly TmdbImageRow[] }>(fetchFn, epUrl, {
    timeoutMs: 2000,
    signal,
  });
  if (!epRes.ok || !Array.isArray(epRes.data.stills)) return [];

  const out: ArtworkCandidate[] = [];
  for (const still of epRes.data.stills) {
    if (!still.file_path || !still.file_path.startsWith("/")) continue;
    out.push({
      source: "tmdb",
      kind: "thumbnail",
      url: `${TMDB_IMAGE_BASE}/w780${still.file_path}`,
      isTextless: true,
      isSeasonSpecific: true,
      seasonNumber,
      width: still.width,
      height: still.height,
      voteAverage: still.vote_average,
      voteCount: still.vote_count,
      titleIdentityVerified: true,
    });
  }
  return out;
}

export async function fetchTmdbArtwork(
  fetchFn: UpstreamFetch,
  apiKey: string | undefined,
  tmdbId: number,
  mediaType: "movie" | "series",
  options: {
    seasonNumber?: number;
    episodeNumber?: number;
    allowSeason1EpisodeFallback?: boolean;
    expectedReleaseYear?: number;
    expectedReleaseDate?: string;
    signal?: AbortSignal;
  } = {},
): Promise<ProviderResult<NormalizedProviderTitleData>> {
  if (!apiKey) return { status: "skipped" };
  const tmdbKind = mediaType === "movie" ? "movie" : "tv";
  const url = new URL(`${TMDB_API_BASE}/${tmdbKind}/${tmdbId}`);
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("append_to_response", "images,external_ids");

  const res = await fetchBoundedJson<TmdbDetailsResponse>(fetchFn, url, {
    timeoutMs: 2200,
    retries: 1,
    signal: options.signal,
  });
  if (!res.ok) {
    return { status: res.status, retryAfterSec: res.retryAfterSec };
  }

  const d = res.data;
  const dateStr = d.release_date ?? d.first_air_date;
  const releaseYear = dateStr && /^\d{4}/.test(dateStr) ? Number(dateStr.slice(0, 4)) : undefined;

  const artworks: ArtworkCandidate[] = [
    ...mapTmdbRows(d.images?.posters, "poster", "w780"),
    ...mapTmdbRows(d.images?.backdrops, "backdrop", "w1280"),
    ...mapTmdbRows(d.images?.logos, "logo", "w500"),
  ];

  // Match TMDB season by release year when a multi-season anime did not specify a TMDB season number.
  let effectiveSeason = options.seasonNumber;
  if (
    mediaType === "series" &&
    effectiveSeason === undefined &&
    options.expectedReleaseYear !== undefined &&
    releaseYear !== undefined &&
    Math.abs(options.expectedReleaseYear - releaseYear) > 1 &&
    Array.isArray(d.seasons)
  ) {
    const yearMatches = d.seasons.filter((s) => {
      if (typeof s.season_number !== "number" || s.season_number < 1 || !s.air_date) return false;
      const sYear = Number(s.air_date.slice(0, 4));
      return Number.isSafeInteger(sYear) && sYear === options.expectedReleaseYear;
    });
    if (yearMatches.length === 1 && yearMatches[0]?.season_number !== undefined) {
      effectiveSeason = yearMatches[0].season_number;
    }
  }

  // Fetch season-specific posters when seasonNumber is requested or uniquely resolved.
  if (mediaType === "series" && effectiveSeason !== undefined) {
    const seasonUrl = new URL(`${TMDB_API_BASE}/tv/${tmdbId}/season/${effectiveSeason}/images`);
    seasonUrl.searchParams.set("api_key", apiKey);
    const seasonRes = await fetchBoundedJson<{ posters?: readonly TmdbImageRow[] }>(
      fetchFn,
      seasonUrl,
      { timeoutMs: 2000, signal: options.signal },
    );
    if (seasonRes.ok) {
      artworks.unshift(
        ...mapTmdbRows(seasonRes.data.posters, "poster", "w780", effectiveSeason),
      );
    }
  }

  if (mediaType === "series" && options.episodeNumber !== undefined) {
    const epCoords = resolveTmdbEpisodeCoordinates(
      d.seasons,
      effectiveSeason,
      options.episodeNumber,
      Boolean(options.allowSeason1EpisodeFallback),
    );
    if (epCoords) {
      const stills = await fetchTmdbEpisodeStills(
        fetchFn,
        apiKey,
        tmdbId,
        epCoords.seasonNumber,
        epCoords.episodeNumber,
        options.signal,
      );
      artworks.push(...stills);
    }
  }

  const isAnimeFromGenres =
    d.genres && d.genres.length > 0 ? d.genres.some((g) => g.id === 16) : undefined;

  return {
    status: "ok",
    data: {
      source: "tmdb",
      mediaType,
      ...(isAnimeFromGenres !== undefined ? { isAnime: isAnimeFromGenres } : {}),
      title: d.title ?? d.name,
      originalTitle: d.original_title ?? d.original_name,
      originalLanguage: d.original_language?.toLowerCase(),
      releaseYear,
      releaseDate: dateStr,
      imdbId: d.external_ids?.imdb_id ?? undefined,
      tmdbId,
      tvdbId: d.external_ids?.tvdb_id ?? undefined,
      ...(effectiveSeason !== undefined ? { tmdbSeason: effectiveSeason } : {}),
      ...(Array.isArray(d.seasons) ? { tmdbSeasons: d.seasons } : {}),
      artworks,
      ...(typeof d.vote_average === "number" && d.vote_average > 0
        ? { rating: { source: "tmdb", value: d.vote_average * 10 } }
        : {}),
    },
  };
}
