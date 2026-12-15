export type ProviderNamespace =
  | "imdb"
  | "tmdb"
  | "tvdb"
  | "kitsu"
  | "anilist"
  | "mal"
  | "anidb";

export type WireMediaType = "movie" | "series";

export type ContentKind =
  | "movie"
  | "series"
  | "anime_series"
  | "anime_movie"
  | "special"
  | "ova"
  | "ona"
  | "compilation";

export type MappingCardinality = "1:1" | "1:many" | "many:1";

export type MappingConfidence =
  | "exact"
  | "verified"
  | "corroborated"
  | "ambiguous"
  | "conflicting"
  | "unverified";

export interface MappingProvenance {
  readonly source: string;
  readonly cardinality: MappingCardinality;
  readonly confidence: MappingConfidence;
  readonly note?: string;
}

export interface ExternalIdSet {
  readonly imdbId?: string;
  readonly tmdbMovieId?: number;
  readonly tmdbTvId?: number;
  readonly tvdbSeriesId?: number;
  readonly tvdbMovieId?: number;
  readonly tvdbSeason?: number;
  readonly tvdbEpisodeOffset?: number;
  readonly tmdbSeason?: number;
  readonly kitsuId?: number;
  readonly anilistId?: number;
  readonly malId?: number;
  readonly anidbId?: number;
}

export interface EpisodeCoordinates {
  readonly nativeEpisodeId?: string;
  readonly playbackEpisodeId?: string;
  readonly seasonNumber?: number;
  readonly episodeNumber?: number;
  readonly absoluteEpisodeNumber?: number;
  readonly courEpisodeNumber?: number;
}

export interface CanonicalContentIdentity {
  readonly nativeNamespace: ProviderNamespace;
  readonly nativeId: string;
  readonly rawRequestId: string;
  readonly contentType: WireMediaType;
  readonly contentKind: ContentKind;
  readonly isAnime: boolean;
  readonly franchiseKey?: string;
  readonly titleKey: string;
  readonly seasonNumber?: number;
  readonly courNumber?: number;
  readonly episode?: EpisodeCoordinates;
  readonly originalLanguage?: string;
  readonly releaseYear?: number;
  readonly releaseDate?: string;
  readonly externalIds: ExternalIdSet;
  readonly confidence: MappingConfidence;
  readonly provenance: readonly MappingProvenance[];
}

export interface RawIdentityInput {
  readonly id?: string | null;
  readonly type?: string | null;
  readonly imdbId?: string | null;
  readonly tmdbId?: string | null;
  readonly tvdbId?: string | null;
  readonly kitsuId?: string | null;
  readonly anilistId?: string | null;
  readonly malId?: string | null;
  readonly anidbId?: string | null;
  readonly season?: number | null;
  readonly episode?: number | null;
  readonly isAnimeHint?: boolean;
  readonly originalLanguage?: string | null;
  readonly releaseYear?: number | null;
  readonly releaseDate?: string | null;
}
