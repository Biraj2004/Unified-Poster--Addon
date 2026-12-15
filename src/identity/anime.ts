import type { AnimeCrosswalkIndex, AnimeCrosswalkRecord } from "./mappings.ts";
import type { CanonicalContentIdentity, ContentKind } from "./types.ts";

export interface AnimeScopeDecision {
  readonly isLaterSeasonOrCour: boolean;
  readonly isSpecialOrOva: boolean;
  readonly isCompilationOrMovie: boolean;
  readonly canUseParentSeriesBackdrop: boolean;
  readonly requiresSeasonArtwork: boolean;
  readonly franchiseKey?: string;
}

const SPECIAL_KINDS = new Set<ContentKind>(["ova", "ona", "special"]);

export function analyzeAnimeScope(
  identity: CanonicalContentIdentity,
  crosswalkRecord?: AnimeCrosswalkRecord,
): AnimeScopeDecision {
  const isSpecialOrOva =
    SPECIAL_KINDS.has(identity.contentKind) ||
    (crosswalkRecord !== undefined && SPECIAL_KINDS.has(crosswalkRecord.contentKind)) ||
    crosswalkRecord?.tvdbSeason === 0;

  const isCompilationOrMovie =
    identity.contentKind === "anime_movie" ||
    identity.contentKind === "compilation" ||
    crosswalkRecord?.contentKind === "anime_movie" ||
    crosswalkRecord?.contentKind === "compilation";

  const tvdbSeason = crosswalkRecord?.tvdbSeason ?? identity.externalIds.tvdbSeason ?? identity.seasonNumber;
  const tvdbOffset = crosswalkRecord?.tvdbEpisodeOffset ?? identity.externalIds.tvdbEpisodeOffset ?? 0;

  const isLaterSeasonOrCour =
    !isSpecialOrOva &&
    !isCompilationOrMovie &&
    ((tvdbSeason !== undefined && tvdbSeason > 1) || tvdbOffset > 0);

  const franchiseKey =
    crosswalkRecord?.tvdbId !== undefined
      ? `tvdb:${crosswalkRecord.tvdbId}`
      : crosswalkRecord?.tmdbId !== undefined && crosswalkRecord.tmdbSide
        ? `tmdb:${crosswalkRecord.tmdbSide}:${crosswalkRecord.tmdbId}`
        : crosswalkRecord?.imdbId
          ? `imdb:${crosswalkRecord.imdbId}`
          : undefined;

  return {
    isLaterSeasonOrCour,
    isSpecialOrOva,
    isCompilationOrMovie,
    // Parent series backdrops are safe as a fallback ONLY for Season 1 or when no season-specific art exists;
    // specials, OVAs, compilation movies, and split cours must prefer their own season/native artwork.
    canUseParentSeriesBackdrop: !isSpecialOrOva && !isCompilationOrMovie && !isLaterSeasonOrCour,
    requiresSeasonArtwork: isLaterSeasonOrCour || isSpecialOrOva,
    franchiseKey,
  };
}

export function enrichIdentityWithCrosswalk(
  identity: CanonicalContentIdentity,
  index: AnimeCrosswalkIndex,
): CanonicalContentIdentity {
  const tryOrder: Array<{
    readonly ns: CanonicalContentIdentity["nativeNamespace"];
    readonly id: string | number;
    readonly season?: number;
  }> = [{ ns: identity.nativeNamespace, id: identity.nativeId, season: identity.seasonNumber }];

  if (identity.externalIds.kitsuId !== undefined && identity.nativeNamespace !== "kitsu") {
    tryOrder.push({ ns: "kitsu", id: identity.externalIds.kitsuId });
  }
  if (identity.externalIds.anilistId !== undefined && identity.nativeNamespace !== "anilist") {
    tryOrder.push({ ns: "anilist", id: identity.externalIds.anilistId });
  }
  if (identity.externalIds.malId !== undefined && identity.nativeNamespace !== "mal") {
    tryOrder.push({ ns: "mal", id: identity.externalIds.malId });
  }
  if (identity.externalIds.anidbId !== undefined && identity.nativeNamespace !== "anidb") {
    tryOrder.push({ ns: "anidb", id: identity.externalIds.anidbId });
  }

  let lookup = index.lookupByNativeId(
    identity.nativeNamespace,
    identity.nativeId,
    identity.contentType,
    identity.seasonNumber,
  );
  for (let i = 1; i < tryOrder.length && lookup.status === "missing"; i++) {
    const alt = tryOrder[i]!;
    lookup = index.lookupByNativeId(alt.ns, alt.id, identity.contentType, alt.season);
  }
  if (lookup.status !== "resolved" || !lookup.record) {
    if (lookup.status === "ambiguous") {
      return {
        ...identity,
        confidence: "ambiguous",
        provenance: [
          ...identity.provenance,
          {
            source: "crosswalk",
            cardinality: lookup.cardinality,
            confidence: "ambiguous",
            note: `Multiple distinct targets (${lookup.candidates.length}) refused`,
          },
        ],
      };
    }
    return identity;
  }

  const rec = lookup.record;
  const scope = analyzeAnimeScope(identity, rec);

  // When a later season/cour or OVA shares parent IMDb/TMDB IDs (e.g., Bleach TYBW sharing tt0434665/tmdb:30984),
  // preserve exact season/cour coordinates and keep `titleKey` distinct from Season 1!
  const effectiveSeason = rec.tvdbSeason ?? identity.seasonNumber;
  const seasonPart = effectiveSeason !== undefined ? `:s${effectiveSeason}` : "";
  const courPart =
    rec.tvdbEpisodeOffset !== undefined && rec.tvdbEpisodeOffset > 0
      ? `:off${rec.tvdbEpisodeOffset}`
      : "";

  const isAnime = identity.isAnime || rec.kitsuId !== undefined || rec.anilistId !== undefined || rec.malId !== undefined;

  return {
    ...identity,
    isAnime,
    contentKind: rec.contentKind,
    franchiseKey: scope.franchiseKey,
    titleKey: `${identity.contentType}:${identity.nativeNamespace}:${identity.nativeId}${seasonPart}${courPart}`,
    seasonNumber: effectiveSeason,
    courNumber:
      identity.courNumber ??
      (rec.tvdbEpisodeOffset !== undefined && rec.tvdbEpisodeOffset > 0 ? 2 : undefined),
    releaseYear: identity.releaseYear ?? rec.releaseYear,
    externalIds: {
      ...identity.externalIds,
      ...(rec.imdbId && !identity.externalIds.imdbId ? { imdbId: rec.imdbId } : {}),
      ...(rec.tmdbSide === "movie" && rec.tmdbId && !identity.externalIds.tmdbMovieId
        ? { tmdbMovieId: rec.tmdbId }
        : {}),
      ...(rec.tmdbSide === "tv" && rec.tmdbId && !identity.externalIds.tmdbTvId
        ? { tmdbTvId: rec.tmdbId }
        : {}),
      ...(rec.tvdbId && !identity.externalIds.tvdbSeriesId ? { tvdbSeriesId: rec.tvdbId } : {}),
      ...(rec.tvdbSeason !== undefined ? { tvdbSeason: rec.tvdbSeason } : {}),
      ...(rec.tvdbEpisodeOffset !== undefined ? { tvdbEpisodeOffset: rec.tvdbEpisodeOffset } : {}),
      ...(rec.tmdbSeason !== undefined ? { tmdbSeason: rec.tmdbSeason } : {}),
      ...(rec.kitsuId && !identity.externalIds.kitsuId ? { kitsuId: rec.kitsuId } : {}),
      ...(rec.anilistId && !identity.externalIds.anilistId ? { anilistId: rec.anilistId } : {}),
      ...(rec.malId && !identity.externalIds.malId ? { malId: rec.malId } : {}),
      ...(rec.anidbId && !identity.externalIds.anidbId ? { anidbId: rec.anidbId } : {}),
    },
    confidence: "verified",
    provenance: [
      ...identity.provenance,
      {
        source: rec.source,
        cardinality: lookup.cardinality,
        confidence: "verified",
      },
    ],
  };
}

/**
 * Checks whether two resolved identities represent the exact same title/season/cour scope
 * (e.g., TVDB/IMDb Bleach 2004 `tt0434665` vs Anime `kitsu:244` on Season 1),
 * while ensuring Bleach TYBW (`kitsu:43078`, season 17 / cour) NEVER collapses onto Bleach 2004.
 */
export function areCrossRouteIdentitiesEquivalent(
  a: CanonicalContentIdentity,
  b: CanonicalContentIdentity,
): boolean {
  if (a.contentType !== b.contentType) return false;
  if (a.contentKind !== b.contentKind) return false;

  const seasonA = a.externalIds.tvdbSeason ?? a.seasonNumber ?? 1;
  const seasonB = b.externalIds.tvdbSeason ?? b.seasonNumber ?? 1;
  if (seasonA !== seasonB) return false;

  const offsetA = a.externalIds.tvdbEpisodeOffset ?? 0;
  const offsetB = b.externalIds.tvdbEpisodeOffset ?? 0;
  if (offsetA !== offsetB) return false;

  if (a.externalIds.kitsuId && b.externalIds.kitsuId) {
    return a.externalIds.kitsuId === b.externalIds.kitsuId;
  }
  if (a.externalIds.tvdbSeriesId && b.externalIds.tvdbSeriesId) {
    return a.externalIds.tvdbSeriesId === b.externalIds.tvdbSeriesId;
  }
  if (a.externalIds.imdbId && b.externalIds.imdbId) {
    return a.externalIds.imdbId === b.externalIds.imdbId;
  }
  if (a.contentType === "movie" && a.externalIds.tmdbMovieId && b.externalIds.tmdbMovieId) {
    return a.externalIds.tmdbMovieId === b.externalIds.tmdbMovieId;
  }
  if (a.contentType === "series" && a.externalIds.tmdbTvId && b.externalIds.tmdbTvId) {
    return a.externalIds.tmdbTvId === b.externalIds.tmdbTvId;
  }
  return false;
}
