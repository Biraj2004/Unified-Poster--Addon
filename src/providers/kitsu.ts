import { fetchBoundedJson, type UpstreamFetch } from "../shared/http.ts";
import type { ArtworkCandidate, NormalizedProviderTitleData, ProviderResult } from "./types.ts";

const KITSU_API_BASE = "https://kitsu.app/api/edge";

interface KitsuAnimeResponse {
  readonly data?: {
    readonly id?: string;
    readonly attributes?: {
      readonly canonicalTitle?: string;
      readonly titles?: Record<string, string>;
      readonly subtype?: string;
      readonly startDate?: string;
      readonly averageRating?: string;
      readonly posterImage?: Record<string, string | undefined>;
      readonly coverImage?: Record<string, string | undefined>;
    };
  };
  readonly included?: ReadonlyArray<{
    readonly type?: string;
    readonly attributes?: {
      readonly externalSite?: string;
      readonly externalId?: string;
    };
  }>;
}

export async function fetchKitsuArtwork(
  fetchFn: UpstreamFetch,
  kitsuId: number,
  signal?: AbortSignal,
): Promise<ProviderResult<NormalizedProviderTitleData>> {
  const url = new URL(`${KITSU_API_BASE}/anime/${kitsuId}?include=mappings`);
  const res = await fetchBoundedJson<KitsuAnimeResponse>(fetchFn, url, {
    timeoutMs: 2400,
    signal,
  });
  if (!res.ok) {
    return { status: res.status, retryAfterSec: res.retryAfterSec };
  }
  const attrs = res.data.data?.attributes;
  if (!attrs) return { status: "not_found" };

  let tvdbId: number | undefined;
  let tvdbSeason: number | undefined;
  let malId: number | undefined;
  let anilistId: number | undefined;
  for (const inc of res.data.included ?? []) {
    if (inc.type !== "mappings" || !inc.attributes) continue;
    const site = inc.attributes.externalSite;
    const ext = inc.attributes.externalId;
    if (!site || !ext) continue;
    if ((site === "thetvdb/series" || site === "thetvdb") && /^\d+$/.test(ext)) {
      tvdbId ??= Number(ext);
    }
    if (site === "thetvdb" && /^(\d+)\/(\d+)$/.test(ext)) {
      const parts = ext.split("/");
      tvdbId ??= Number(parts[0]);
      tvdbSeason ??= Number(parts[1]);
    }
    if (site === "myanimelist/anime" && /^\d+$/.test(ext)) malId ??= Number(ext);
    if (site === "anilist/anime" && /^\d+$/.test(ext)) anilistId ??= Number(ext);
  }

  const artworks: ArtworkCandidate[] = [];
  const posterUrl = attrs.posterImage?.large ?? attrs.posterImage?.original;
  if (posterUrl && posterUrl.startsWith("https://")) {
    artworks.push({
      source: "kitsu",
      kind: "poster",
      url: posterUrl,
      language: null,
      isTextless: false,
      isSeasonSpecific: true,
      titleIdentityVerified: true,
    });
  }
  const coverUrl = attrs.coverImage?.original ?? attrs.coverImage?.large;
  if (coverUrl && coverUrl.startsWith("https://")) {
    artworks.push({
      source: "kitsu",
      kind: "backdrop",
      url: coverUrl,
      language: null,
      isTextless: false,
      // Kitsu coverImage is a narrow banner (approx. 4:1); keep as fallback without starving 16:9 clean backdrops.
      isSeasonSpecific: false,
      titleIdentityVerified: true,
    });
  }

  const subtype = attrs.subtype?.toLowerCase();
  const mediaType = subtype === "movie" ? "movie" : "series";
  const contentKind =
    subtype === "movie"
      ? "anime_movie"
      : subtype === "ova"
        ? "ova"
        : subtype === "ona"
          ? "ona"
          : subtype === "special"
            ? "special"
            : "anime_series";
  const releaseYear =
    attrs.startDate && /^\d{4}/.test(attrs.startDate) ? Number(attrs.startDate.slice(0, 4)) : undefined;
  const ratingVal = attrs.averageRating ? Number(attrs.averageRating) : NaN;

  return {
    status: "ok",
    data: {
      source: "kitsu",
      mediaType,
      contentKind,
      isAnime: true,
      title: attrs.canonicalTitle,
      originalTitle: attrs.titles?.ja_jp,
      originalLanguage: "ja",
      releaseYear,
      releaseDate: attrs.startDate?.slice(0, 10),
      tvdbId,
      tvdbSeason,
      kitsuId,
      anilistId,
      malId,
      artworks,
      ...(Number.isFinite(ratingVal) && ratingVal > 0
        ? { rating: { source: "kitsu", value: ratingVal } }
        : {}),
    },
  };
}
