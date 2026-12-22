import type { ContentKind } from "../identity/types.ts";

export type ArtworkProviderName =
  | "unifiedmeta"
  | "tmdb"
  | "tvdb"
  | "fanart"
  | "kitsu"
  | "anilist"
  | "cinemeta";

export type ArtworkCandidateKind = "poster" | "landscape" | "backdrop" | "logo" | "thumbnail";

export interface ArtworkCandidate {
  readonly source: ArtworkProviderName;
  readonly kind: ArtworkCandidateKind;
  readonly url: string;
  readonly language?: string | null;
  readonly isTextless?: boolean;
  readonly isSeasonSpecific?: boolean;
  readonly seasonNumber?: number;
  readonly width?: number;
  readonly height?: number;
  readonly voteAverage?: number;
  readonly voteCount?: number;
  readonly providerScore?: number;
  readonly titleIdentityVerified: boolean;
}

export interface NormalizedProviderTitleData {
  readonly source: ArtworkProviderName;
  readonly mediaType: "movie" | "series";
  readonly contentKind?: ContentKind;
  readonly isAnime?: boolean;
  readonly title?: string;
  readonly originalTitle?: string;
  readonly originalLanguage?: string;
  readonly releaseYear?: number;
  readonly releaseDate?: string;
  readonly imdbId?: string;
  readonly tmdbId?: number;
  readonly tvdbId?: number;
  readonly tvdbSeason?: number;
  readonly tmdbSeason?: number;
  readonly kitsuId?: number;
  readonly anilistId?: number;
  readonly malId?: number;
  readonly hasPrequel?: boolean;
  readonly tmdbSeasons?: ReadonlyArray<{
    readonly season_number?: number;
    readonly episode_count?: number;
  }>;
  readonly artworks: readonly ArtworkCandidate[];
  readonly rating?: {
    readonly source: string;
    readonly value: number;
  };
}

export type ProviderStatus =
  | "ok"
  | "not_found"
  | "rate_limited"
  | "timeout"
  | "auth_error"
  | "upstream_error"
  | "skipped";

export interface ProviderResult<T> {
  readonly status: ProviderStatus;
  readonly data?: T;
  readonly retryAfterSec?: number;
}
