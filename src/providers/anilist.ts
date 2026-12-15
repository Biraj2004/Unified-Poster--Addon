import { fetchBoundedJson, type UpstreamFetch } from "../shared/http.ts";
import type { ArtworkCandidate, NormalizedProviderTitleData, ProviderResult } from "./types.ts";

const ANILIST_API_URL = "https://graphql.anilist.co";

const ANILIST_QUERY = `
query ($id: Int, $mal: Int) {
  Media(id: $id, idMal: $mal, type: ANIME) {
    id
    idMal
    format
    title { romaji english native }
    startDate { year month day }
    averageScore
    coverImage { extraLarge large }
    bannerImage
    relations {
      edges {
        relationType
        node { id type format }
      }
    }
  }
}
`;

let anilistQuietUntilMs = 0;

export function __resetAniListCooldownForTest(): void {
  anilistQuietUntilMs = 0;
}

export async function fetchAniListArtwork(
  fetchFn: UpstreamFetch,
  ids: { readonly anilistId?: number; readonly malId?: number },
  signal?: AbortSignal,
): Promise<ProviderResult<NormalizedProviderTitleData>> {
  if (!ids.anilistId && !ids.malId) return { status: "skipped" };
  if (Date.now() < anilistQuietUntilMs) {
    return {
      status: "rate_limited",
      retryAfterSec: Math.ceil((anilistQuietUntilMs - Date.now()) / 1000),
    };
  }

  const variables = ids.anilistId ? { id: ids.anilistId } : { mal: ids.malId };
  const res = await fetchBoundedJson<{
    data?: {
      Media?: {
        id?: number;
        idMal?: number;
        format?: string;
        title?: { romaji?: string; english?: string; native?: string };
        startDate?: { year?: number; month?: number; day?: number };
        averageScore?: number;
        coverImage?: { extraLarge?: string; large?: string };
        bannerImage?: string;
        relations?: {
          edges?: ReadonlyArray<{
            relationType?: string;
            node?: { id?: number; type?: string; format?: string };
          }>;
        };
      };
    };
  }>(fetchFn, new URL(ANILIST_API_URL), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: ANILIST_QUERY, variables }),
    timeoutMs: 2400,
    signal,
  });

  if (!res.ok) {
    if (res.status === "rate_limited") {
      anilistQuietUntilMs = Date.now() + (res.retryAfterSec ?? 60) * 1000;
    }
    return { status: res.status, retryAfterSec: res.retryAfterSec };
  }

  const media = res.data.data?.Media;
  if (!media || !media.id) return { status: "not_found" };

  const artworks: ArtworkCandidate[] = [];
  const coverUrl = media.coverImage?.extraLarge ?? media.coverImage?.large;
  if (coverUrl && coverUrl.startsWith("https://")) {
    artworks.push({
      source: "anilist",
      kind: "poster",
      url: coverUrl,
      language: null,
      isTextless: false,
      isSeasonSpecific: true,
      titleIdentityVerified: true,
    });
  }
  if (media.bannerImage && media.bannerImage.startsWith("https://")) {
    artworks.push({
      source: "anilist",
      kind: "backdrop",
      url: media.bannerImage,
      language: null,
      isTextless: false,
      // Keep narrow AniList banners available as landscape fallback without hiding 16:9 clean backdrops.
      isSeasonSpecific: false,
      titleIdentityVerified: true,
    });
  }

  const hasPrequel = (media.relations?.edges ?? []).some(
    (edge) => edge.relationType === "PREQUEL" && edge.node?.type === "ANIME",
  );

  const pad2 = (n?: number) => (n ? String(n).padStart(2, "0") : undefined);
  const start = media.startDate;
  const releaseDate =
    start?.year && start.month && start.day
      ? `${start.year}-${pad2(start.month)}-${pad2(start.day)}`
      : undefined;

  const formatUpper = media.format?.toUpperCase();
  const contentKind =
    formatUpper === "MOVIE"
      ? "anime_movie"
      : formatUpper === "OVA"
        ? "ova"
        : formatUpper === "ONA"
          ? "ona"
          : formatUpper === "SPECIAL"
            ? "special"
            : "anime_series";

  return {
    status: "ok",
    data: {
      source: "anilist",
      mediaType: formatUpper === "MOVIE" ? "movie" : "series",
      contentKind,
      isAnime: true,
      title: media.title?.english ?? media.title?.romaji,
      originalTitle: media.title?.native,
      originalLanguage: "ja",
      releaseYear: start?.year,
      releaseDate,
      anilistId: media.id,
      malId: media.idMal ?? undefined,
      hasPrequel,
      artworks,
      ...(typeof media.averageScore === "number" && media.averageScore > 0
        ? { rating: { source: "anilist", value: media.averageScore } }
        : {}),
    },
  };
}
