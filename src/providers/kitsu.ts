import { resolveSafeEpisodeStillUrl } from "../artwork/thumbnails.ts";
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

interface KitsuEpisodesResponse {
  readonly data?: ReadonlyArray<{
    readonly id?: string;
    readonly attributes?: {
      readonly number?: number;
      readonly relativeNumber?: number;
      readonly thumbnail?: Record<string, string | undefined>;
    };
  }>;
}

export async function fetchKitsuArtwork(
  fetchFn: UpstreamFetch,
  kitsuId: number,
  signalOrOptions?: AbortSignal | { readonly signal?: AbortSignal; readonly episodeNumber?: number },
): Promise<ProviderResult<NormalizedProviderTitleData>> {
  const signal =
    signalOrOptions && "aborted" in signalOrOptions ? signalOrOptions : signalOrOptions?.signal;
  const episodeNumber =
    signalOrOptions && !("aborted" in signalOrOptions) ? signalOrOptions.episodeNumber : undefined;

  const url = new URL(`${KITSU_API_BASE}/anime/${kitsuId}?include=mappings`);
  let epPromise: ReturnType<typeof fetchBoundedJson<KitsuEpisodesResponse>> | Promise<undefined>;
  if (episodeNumber !== undefined) {
    const epUrl = new URL(`${KITSU_API_BASE}/anime/${kitsuId}/episodes`);
    epUrl.searchParams.set("filter[number]", String(episodeNumber));
    epUrl.searchParams.set("page[limit]", "5");
    epPromise = fetchBoundedJson<KitsuEpisodesResponse>(fetchFn, epUrl, { timeoutMs: 2000, signal });
  } else {
    epPromise = Promise.resolve(undefined);
  }

  const [res, epRes] = await Promise.all([
    fetchBoundedJson<KitsuAnimeResponse>(fetchFn, url, {
      timeoutMs: 2400,
      signal,
    }),
    epPromise,
  ]);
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

  if (episodeNumber !== undefined && epRes?.ok && Array.isArray(epRes.data.data)) {
    const matchedEp = epRes.data.data.find(
      (ep) =>
        ep.attributes?.number === episodeNumber ||
        ep.attributes?.relativeNumber === episodeNumber,
    );
    const thumb = matchedEp?.attributes?.thumbnail;
    const epThumbUrl = resolveSafeEpisodeStillUrl(
      thumb?.original ?? thumb?.large ?? thumb?.medium ?? thumb?.small,
    );
    if (epThumbUrl) {
      artworks.push({
        source: "kitsu",
        kind: "thumbnail",
        url: epThumbUrl,
        language: null,
        isTextless: true,
        isSeasonSpecific: true,
        titleIdentityVerified: true,
      });
    }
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
