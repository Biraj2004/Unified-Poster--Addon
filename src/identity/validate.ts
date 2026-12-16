import type { CanonicalContentIdentity, ContentKind, WireMediaType } from "./types.ts";

export interface MappingCandidateMetadata {
  readonly source: string;
  readonly mediaType: WireMediaType;
  readonly contentKind?: ContentKind;
  readonly isAnime?: boolean;
  readonly title?: string;
  readonly originalTitle?: string;
  readonly alternativeTitles?: readonly string[];
  readonly originalLanguage?: string;
  readonly releaseYear?: number;
  readonly releaseDate?: string;
  readonly episodeCount?: number;
  readonly seasonNumber?: number;
  readonly tvdbSeason?: number;
  readonly imdbId?: string;
  readonly tmdbId?: number;
  readonly tvdbId?: number;
  readonly titleOnlyMatch?: boolean;
}

export interface ValidationOutcome {
  readonly accepted: boolean;
  readonly reason:
    | "exact_id_match"
    | "verified_scope_match"
    | "type_mismatch"
    | "year_conflict"
    | "date_conflict"
    | "anime_live_action_conflict"
    | "season_collapse_blocked"
    | "special_collapse_blocked"
    | "title_only_rejected"
    | "imdb_conflict"
    | "tmdb_conflict"
    | "tvdb_conflict";
  readonly confidence: "verified" | "corroborated" | "conflicting" | "unverified";
}

const MAX_AIR_DATE_DRIFT_DAYS = 14;
const MAX_YEAR_DRIFT = 1;

function daysBetween(isoA: string, isoB: string): number | undefined {
  const a = Date.parse(`${isoA.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${isoB.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return undefined;
  return Math.abs(a - b) / 86_400_000;
}

export function validateMappingCandidate(
  identity: CanonicalContentIdentity,
  candidate: MappingCandidateMetadata,
): ValidationOutcome {
  // Never match solely on fuzzy title similarity without corroborating evidence.
  if (candidate.titleOnlyMatch) {
    return {
      accepted: false,
      reason: "title_only_rejected",
      confidence: "unverified",
    };
  }

  // Never collapse movie <-> series (e.g., Demon Slayer Mugen Train movie vs TV recut).
  if (candidate.mediaType !== identity.contentType) {
    return {
      accepted: false,
      reason: "type_mismatch",
      confidence: "conflicting",
    };
  }

  const expectedTmdbId =
    identity.contentType === "movie"
      ? identity.externalIds.tmdbMovieId
      : identity.externalIds.tmdbTvId;
  const expectedTvdbId =
    identity.contentType === "movie"
      ? identity.externalIds.tvdbMovieId
      : identity.externalIds.tvdbSeriesId;

  const hasExactGeneralDbId =
    (candidate.source === "tmdb" || candidate.source === "tvdb") &&
    ((identity.externalIds.imdbId !== undefined && candidate.imdbId === identity.externalIds.imdbId) ||
      (expectedTmdbId !== undefined && candidate.tmdbId === expectedTmdbId) ||
      (expectedTvdbId !== undefined && candidate.tvdbId === expectedTvdbId));

  // Never collapse anime <-> live-action adaptations (e.g., Tomodachi Game anime vs 2017/2022 drama).
  // Allow an animation entry fetched by exact matching TMDB/TVDB ID when the caller sent generic `movie`/`series`.
  if (
    (identity.isAnime && candidate.isAnime === false) ||
    (!identity.isAnime && candidate.isAnime === true && !hasExactGeneralDbId)
  ) {
    return {
      accepted: false,
      reason: "anime_live_action_conflict",
      confidence: "conflicting",
    };
  }

  // Never collapse specials/OVAs/ONAs/compilations onto regular TV parent artwork.
  const isSpecial =
    identity.contentKind === "ova" ||
    identity.contentKind === "ona" ||
    identity.contentKind === "special" ||
    identity.contentKind === "compilation";
  if (isSpecial && candidate.seasonNumber === 1 && candidate.contentKind === "series") {
    return {
      accepted: false,
      reason: "special_collapse_blocked",
      confidence: "conflicting",
    };
  }

  // Allow parent-series IMDb/year drift when verified multi-season parent series metadata (TMDB/TVDB)
  // explicitly matches the mapped parent TMDB/TVDB ID and target season > 1 (e.g. Bleach TYBW sharing parent 30984/74796).
  const isVerifiedLaterSeasonParent =
    (candidate.source === "tvdb" || candidate.source === "tmdb") &&
    candidate.tvdbSeason !== undefined &&
    candidate.tvdbSeason > 1 &&
    identity.seasonNumber !== undefined &&
    identity.seasonNumber > 1 &&
    ((expectedTvdbId !== undefined && candidate.tvdbId === expectedTvdbId) ||
      (expectedTmdbId !== undefined && candidate.tmdbId === expectedTmdbId));

  // Never let explicit IMDb, TMDB, or TVDB conflicts override native identity,
  // except parent-series IMDb IDs on corroborated multi-season TMDB/TVDB parents.
  if (
    identity.externalIds.imdbId &&
    candidate.imdbId &&
    identity.externalIds.imdbId !== candidate.imdbId &&
    !isVerifiedLaterSeasonParent
  ) {
    return {
      accepted: false,
      reason: "imdb_conflict",
      confidence: "conflicting",
    };
  }

  if (expectedTmdbId !== undefined && candidate.tmdbId !== undefined && expectedTmdbId !== candidate.tmdbId) {
    return {
      accepted: false,
      reason: "tmdb_conflict",
      confidence: "conflicting",
    };
  }

  if (expectedTvdbId !== undefined && candidate.tvdbId !== undefined && expectedTvdbId !== candidate.tvdbId) {
    return {
      accepted: false,
      reason: "tvdb_conflict",
      confidence: "conflicting",
    };
  }

  // Block season > 1 or tvdbSeason > 1 from silently overwriting Season 1 parent scope
  // unless candidate explicitly represents that matching season.
  if (
    candidate.tvdbSeason !== undefined &&
    candidate.tvdbSeason > 1 &&
    identity.seasonNumber !== undefined &&
    identity.seasonNumber !== candidate.tvdbSeason
  ) {
    return {
      accepted: false,
      reason: "season_collapse_blocked",
      confidence: "conflicting",
    };
  }

  // Verify release date or release year alignment when both sides are known.
  if (identity.releaseDate && candidate.releaseDate) {
    const diff = daysBetween(identity.releaseDate, candidate.releaseDate);
    if (diff !== undefined && diff > MAX_AIR_DATE_DRIFT_DAYS && !isVerifiedLaterSeasonParent) {
      return {
        accepted: false,
        reason: "date_conflict",
        confidence: "conflicting",
      };
    }
  } else if (
    identity.releaseYear !== undefined &&
    candidate.releaseYear !== undefined &&
    Math.abs(identity.releaseYear - candidate.releaseYear) > MAX_YEAR_DRIFT &&
    !isVerifiedLaterSeasonParent
  ) {
    // Prevents 1957 vs 1997, 1984 vs 2024, FMA 2003 vs 2009, HxH 1999 vs 2011, Fruits Basket 2001 vs 2019.
    return {
      accepted: false,
      reason: "year_conflict",
      confidence: "conflicting",
    };
  }

  const exactId =
    (identity.externalIds.imdbId && candidate.imdbId === identity.externalIds.imdbId) ||
    (identity.contentType === "movie" &&
      identity.externalIds.tmdbMovieId !== undefined &&
      candidate.tmdbId === identity.externalIds.tmdbMovieId) ||
    (identity.contentType === "series" &&
      identity.externalIds.tmdbTvId !== undefined &&
      candidate.tmdbId === identity.externalIds.tmdbTvId) ||
    (identity.externalIds.tvdbSeriesId !== undefined &&
      candidate.tvdbId === identity.externalIds.tvdbSeriesId);

  return {
    accepted: true,
    reason: exactId ? "exact_id_match" : "verified_scope_match",
    confidence: exactId ? "verified" : "corroborated",
  };
}
