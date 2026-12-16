import { fetchBoundedJson, type UpstreamFetch } from "../shared/http.ts";

const TMDB_API_BASE = "https://api.themoviedb.org/3";

interface TmdbSearchRow {
  readonly id?: number;
  readonly title?: string;
  readonly original_title?: string;
  readonly name?: string;
  readonly original_name?: string;
  readonly original_language?: string;
  readonly release_date?: string;
  readonly first_air_date?: string;
  readonly genre_ids?: readonly number[];
}

function normalizeTitle(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/['’`:!?.,\-_/()[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titlesCompatible(a: string, b: string): boolean {
  const na = normalizeTitle(a);
  const nb = normalizeTitle(b);
  if (!na || !nb) return false;
  return na === nb || na.startsWith(`${nb} `) || nb.startsWith(`${na} `);
}

/**
 * Discovers a TMDB movie/TV ID for anime entries lacking an explicit TMDB mapping,
 * enforcing Animation genre (16), release-year proximity (±1), and title agreement
 * so live-action adaptations and wrong remakes are never selected.
 */
export async function discoverTmdbAnimeMatch(
  fetchFn: UpstreamFetch,
  apiKey: string | undefined,
  params: {
    readonly title?: string;
    readonly originalTitle?: string;
    readonly mediaType: "movie" | "series";
    readonly releaseYear?: number;
    readonly signal?: AbortSignal;
  },
): Promise<{ readonly tmdbId: number } | undefined> {
  if (!apiKey || !params.title || params.releaseYear === undefined) return undefined;

  const queries = [params.title];
  if (
    params.originalTitle &&
    normalizeTitle(params.originalTitle) !== normalizeTitle(params.title)
  ) {
    queries.push(params.originalTitle);
  }

  for (const query of queries) {
    const endpoint = params.mediaType === "movie" ? "movie" : "tv";
    const url = new URL(`${TMDB_API_BASE}/search/${endpoint}`);
    url.searchParams.set("api_key", apiKey);
    url.searchParams.set("query", query);
    url.searchParams.set("include_adult", "false");

    const res = await fetchBoundedJson<{ readonly results?: readonly TmdbSearchRow[] }>(
      fetchFn,
      url,
      { timeoutMs: 1800, signal: params.signal },
    );
    if (!res.ok || !Array.isArray(res.data.results)) continue;

    for (const row of res.data.results) {
      if (!row.id || !Number.isSafeInteger(row.id) || row.id <= 0) continue;
      if (!Array.isArray(row.genre_ids) || !row.genre_ids.includes(16)) continue;

      const lang = row.original_language?.toLowerCase();
      if (lang && lang !== "ja") continue;

      const dateStr = row.release_date ?? row.first_air_date ?? "";
      const rowYear = /^\d{4}/.test(dateStr) ? Number(dateStr.slice(0, 4)) : undefined;
      if (rowYear === undefined || Math.abs(rowYear - params.releaseYear) > 1) continue;

      const rowTitles = [row.title, row.name, row.original_title, row.original_name].filter(
        (t): t is string => Boolean(t && t.trim().length > 0),
      );
      const inputTitles = [params.title, params.originalTitle].filter(
        (t): t is string => Boolean(t && t.trim().length > 0),
      );
      const matched = inputTitles.some((src) => rowTitles.some((cand) => titlesCompatible(src, cand)));
      if (matched) {
        return { tmdbId: row.id };
      }
    }
  }

  return undefined;
}
