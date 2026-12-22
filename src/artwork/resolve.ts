import type { RenderProfile } from "../config/schema.ts";
import { analyzeAnimeScope } from "../identity/anime.ts";
import type { CanonicalContentIdentity } from "../identity/types.ts";
import { validateMappingCandidate } from "../identity/validate.ts";
import { fetchAniListArtwork } from "../providers/anilist.ts";
import { discoverTmdbAnimeMatch } from "../providers/anime-bridge.ts";
import { fetchFanartArtwork } from "../providers/fanart.ts";
import { fetchKitsuArtwork } from "../providers/kitsu.ts";
import {
  fetchTmdbArtwork,
  fetchTmdbEpisodeStills,
  findTmdbByImdb,
  findTmdbByTvdb,
  resolveTmdbEpisodeCoordinates,
} from "../providers/tmdb.ts";
import { fetchTvdbArtwork, findTvdbByImdb } from "../providers/tvdb.ts";
import { resolveLogoSelection } from "../logos/resolve.ts";
import type { ArtworkCandidate, NormalizedProviderTitleData, ProviderStatus } from "../providers/types.ts";
import { TRUSTED_ARTWORK_HOSTS, validateExternalHttpsUrl, type UpstreamFetch } from "../shared/http.ts";
import { rankArtworkCandidates } from "./rank.ts";

export interface ProviderCredentials {
  readonly tmdbApiKey?: string;
  readonly tvdbApiKey?: string;
  readonly fanartApiKey?: string;
  readonly mdblistApiKey?: string;
}

export interface ArtworkResolutionOutput {
  readonly selected?: ArtworkCandidate;
  readonly candidates: readonly ArtworkCandidate[];
  readonly logos: readonly ArtworkCandidate[];
  readonly originalLanguage?: string;
  readonly releaseYear?: number;
  readonly providerStatuses: Record<string, ProviderStatus>;
}

function collectVerifiedArtworks(
  identity: CanonicalContentIdentity,
  data: NormalizedProviderTitleData,
): ArtworkCandidate[] {
  const effectiveTvdbSeason =
    data.source === "tmdb"
      ? data.tmdbSeason !== undefined && data.tmdbSeason === identity.externalIds.tmdbSeason
        ? identity.seasonNumber
        : identity.externalIds.tvdbSeason
      : data.source === "tvdb"
        ? (data.tvdbSeason ?? identity.externalIds.tvdbSeason)
        : undefined;

  const check = validateMappingCandidate(identity, {
    source: data.source,
    mediaType: data.mediaType,
    contentKind: data.contentKind,
    isAnime:
      data.isAnime ?? (data.source === "kitsu" || data.source === "anilist" ? true : undefined),
    originalLanguage: data.originalLanguage,
    releaseYear: data.releaseYear,
    releaseDate: data.releaseDate,
    imdbId: data.imdbId,
    tmdbId: data.tmdbId,
    tvdbId: data.tvdbId,
    seasonNumber: identity.seasonNumber,
    tvdbSeason: effectiveTvdbSeason,
  });

  if (!check.accepted) return [];
  return [...data.artworks];
}

export async function resolveArtworkForIdentity(
  fetchFn: UpstreamFetch,
  identity: CanonicalContentIdentity,
  profile: RenderProfile,
  creds: ProviderCredentials,
  options: { signal?: AbortSignal; trustedFallbackUrl?: string } = {},
): Promise<ArtworkResolutionOutput> {
  const providerStatuses: Record<string, ProviderStatus> = {};
  const allCandidates: ArtworkCandidate[] = [];
  let originalLanguage = identity.originalLanguage;
  let releaseYear = identity.releaseYear;

  let tmdbId =
    identity.contentType === "movie"
      ? identity.externalIds.tmdbMovieId
      : identity.externalIds.tmdbTvId;

  let tvdbId =
    identity.contentType === "movie"
      ? identity.externalIds.tvdbMovieId
      : identity.externalIds.tvdbSeriesId;

  // Bounded parallel pre-lookup when external IDs are missing so IMDb routes never starve if TMDB stalls.
  if (identity.externalIds.imdbId && (!tmdbId || !tvdbId)) {
    const [foundTmdb, foundTvdb] = await Promise.all([
      !tmdbId && creds.tmdbApiKey
        ? findTmdbByImdb(
            fetchFn,
            creds.tmdbApiKey,
            identity.externalIds.imdbId,
            identity.contentType,
            options.signal,
          ).then((res) => {
            providerStatuses.tmdb_find = res.status;
            return res;
          })
        : Promise.resolve(undefined),
      !tvdbId && creds.tvdbApiKey
        ? findTvdbByImdb(
            fetchFn,
            creds.tvdbApiKey,
            identity.externalIds.imdbId,
            identity.contentType,
            options.signal,
          ).then((res) => {
            providerStatuses.tvdb_find = res.status;
            return res;
          })
        : Promise.resolve(undefined),
    ]);
    if (foundTmdb?.status === "ok" && foundTmdb.data) {
      tmdbId = foundTmdb.data.tmdbId;
    }
    if (foundTvdb?.status === "ok" && foundTvdb.data) {
      tvdbId = foundTvdb.data.tvdbId;
    }
  } else if (!tmdbId && !identity.externalIds.imdbId && tvdbId && creds.tmdbApiKey && identity.contentType === "series") {
    const foundTvdb = await findTmdbByTvdb(
      fetchFn,
      creds.tmdbApiKey,
      tvdbId,
      identity.contentType,
      options.signal,
    );
    providerStatuses.tmdb_find_tvdb = foundTvdb.status;
    if (foundTvdb.status === "ok" && foundTvdb.data) {
      tmdbId = foundTvdb.data.tmdbId;
    }
  }

  const validationIdentity: CanonicalContentIdentity =
    tmdbId !== undefined || tvdbId !== undefined
      ? {
          ...identity,
          externalIds: {
            ...identity.externalIds,
            ...(tmdbId !== undefined
              ? identity.contentType === "movie"
                ? { tmdbMovieId: identity.externalIds.tmdbMovieId ?? tmdbId }
                : { tmdbTvId: identity.externalIds.tmdbTvId ?? tmdbId }
              : {}),
            ...(tvdbId !== undefined
              ? identity.contentType === "movie"
                ? { tvdbMovieId: identity.externalIds.tvdbMovieId ?? tvdbId }
                : { tvdbSeriesId: identity.externalIds.tvdbSeriesId ?? tvdbId }
              : {}),
          },
        }
      : identity;

  const earlyAnimeScope = identity.isAnime ? analyzeAnimeScope(identity) : undefined;
  const wantsEpisodeStill =
    profile.shape === "thumbnail" && identity.episode?.episodeNumber !== undefined;
  const episodeNumberForQuery = wantsEpisodeStill ? identity.episode?.episodeNumber : undefined;

  const tasks: Array<Promise<void>> = [];

  let tmdbFetched = false;
  let tmdbSeasons: NormalizedProviderTitleData["tmdbSeasons"];
  // Bounded fan-out: query at most the relevant providers for this identity/profile.
  if (tmdbId && creds.tmdbApiKey) {
    tmdbFetched = true;
    tasks.push(
      fetchTmdbArtwork(fetchFn, creds.tmdbApiKey, tmdbId, identity.contentType, {
        seasonNumber: identity.externalIds.tmdbSeason ?? identity.seasonNumber,
        episodeNumber: episodeNumberForQuery,
        allowSeason1EpisodeFallback: wantsEpisodeStill && !identity.isAnime,
        expectedReleaseYear: identity.releaseYear,
        expectedReleaseDate: identity.releaseDate,
        signal: options.signal,
      }).then((res) => {
        providerStatuses.tmdb = res.status;
        if (res.status === "ok" && res.data) {
          originalLanguage ??= res.data.originalLanguage;
          releaseYear ??= res.data.releaseYear;
          tmdbSeasons ??= res.data.tmdbSeasons;
          allCandidates.push(...collectVerifiedArtworks(validationIdentity, res.data));
        }
      }),
    );
  }

  let tvdbFetched = false;
  if (tvdbId && creds.tvdbApiKey) {
    tvdbFetched = true;
    tasks.push(
      fetchTvdbArtwork(fetchFn, creds.tvdbApiKey, tvdbId, identity.contentType, {
        seasonNumber: identity.externalIds.tvdbSeason ?? identity.seasonNumber,
        episodeNumber: episodeNumberForQuery,
        skipAbsoluteFallback: Boolean(
          earlyAnimeScope?.isLaterSeasonOrCour || earlyAnimeScope?.isSpecialOrOva,
        ),
        signal: options.signal,
      }).then((res) => {
        providerStatuses.tvdb = res.status;
        if (res.status === "ok" && res.data) {
          originalLanguage ??= res.data.originalLanguage;
          releaseYear ??= res.data.releaseYear;
          allCandidates.push(...collectVerifiedArtworks(validationIdentity, res.data));
        }
      }),
    );
  }

  let kitsuData: NormalizedProviderTitleData | undefined;
  if (identity.isAnime && identity.externalIds.kitsuId) {
    tasks.push(
      fetchKitsuArtwork(fetchFn, identity.externalIds.kitsuId, {
        signal: options.signal,
        episodeNumber: episodeNumberForQuery,
      }).then((res) => {
        providerStatuses.kitsu = res.status;
        if (res.status === "ok" && res.data) {
          kitsuData = res.data;
          originalLanguage ??= res.data.originalLanguage;
          releaseYear ??= res.data.releaseYear;
          allCandidates.push(...collectVerifiedArtworks(identity, res.data));
        }
      }),
    );
  }

  // Fetch Fanart.tv when explicitly requested OR when Fanart key is supplied for logos,
  // landscape art, or TVDB-absent anime enrichment (runs bounded in parallel).
  let fanartFetched = false;
  const fanartLookupId =
    identity.contentType === "movie"
      ? (identity.externalIds.imdbId ?? (tmdbId ? String(tmdbId) : undefined))
      : tvdbId
        ? String(tvdbId)
        : undefined;
  const wantsFanart =
    profile.animePosterSource === "fanart" ||
    profile.animeProviderSource === "fanart" ||
    profile.shape === "logo" ||
    profile.shape === "landscape" ||
    profile.shape === "poster";
  if (wantsFanart && fanartLookupId && creds.fanartApiKey) {
    fanartFetched = true;
    tasks.push(
      fetchFanartArtwork(
        fetchFn,
        creds.fanartApiKey,
        fanartLookupId,
        identity.contentType,
        options.signal,
      ).then((res) => {
        providerStatuses.fanart = res.status;
        if (res.status === "ok" && res.data) {
          allCandidates.push(...collectVerifiedArtworks(identity, res.data));
        }
      }),
    );
  }

  await Promise.all(tasks);

  // Dynamic anime identity chaining (for niche/old/seasonal anime not in the compact crosswalk).
  const discoveredTvdbId = tvdbId ?? kitsuData?.tvdbId;
  const discoveredTvdbSeason = identity.externalIds.tvdbSeason ?? kitsuData?.tvdbSeason ?? identity.seasonNumber;
  const discoveredAnilistId = identity.externalIds.anilistId ?? kitsuData?.anilistId;
  const discoveredMalId = identity.externalIds.malId ?? kitsuData?.malId;

  let anilistData: NormalizedProviderTitleData | undefined;
  const stage2Tasks: Array<Promise<void>> = [];

  if (identity.isAnime && (discoveredAnilistId || discoveredMalId)) {
    stage2Tasks.push(
      fetchAniListArtwork(
        fetchFn,
        {
          anilistId: discoveredAnilistId,
          malId: discoveredMalId,
        },
        options.signal,
      ).then((res) => {
        providerStatuses.anilist = res.status;
        if (res.status === "ok" && res.data) {
          anilistData = res.data;
          originalLanguage ??= res.data.originalLanguage;
          releaseYear ??= res.data.releaseYear;
          allCandidates.push(...collectVerifiedArtworks(identity, res.data));
        }
      }),
    );
  }

  if (identity.isAnime && !tvdbFetched && discoveredTvdbId && creds.tvdbApiKey) {
    stage2Tasks.push(
      fetchTvdbArtwork(fetchFn, creds.tvdbApiKey, discoveredTvdbId, identity.contentType, {
        seasonNumber: discoveredTvdbSeason,
        episodeNumber: episodeNumberForQuery,
        skipAbsoluteFallback: Boolean(
          earlyAnimeScope?.isLaterSeasonOrCour ||
            earlyAnimeScope?.isSpecialOrOva ||
            (discoveredTvdbSeason !== undefined && discoveredTvdbSeason > 1),
        ),
        signal: options.signal,
      }).then((res) => {
        providerStatuses.tvdb = res.status;
        if (res.status === "ok" && res.data) {
          originalLanguage ??= res.data.originalLanguage;
          releaseYear ??= res.data.releaseYear;
          allCandidates.push(...collectVerifiedArtworks(identity, res.data));
        }
      }),
    );
  }

  if (identity.isAnime && !fanartFetched && discoveredTvdbId && creds.fanartApiKey && wantsFanart) {
    fanartFetched = true;
    stage2Tasks.push(
      fetchFanartArtwork(
        fetchFn,
        creds.fanartApiKey,
        String(discoveredTvdbId),
        identity.contentType,
        options.signal,
      ).then((res) => {
        providerStatuses.fanart = res.status;
        if (res.status === "ok" && res.data) {
          allCandidates.push(...collectVerifiedArtworks(identity, res.data));
        }
      }),
    );
  }

  await Promise.all(stage2Tasks);

  const discoveredContentKind = kitsuData?.contentKind ?? anilistData?.contentKind ?? identity.contentKind;
  const animeScope = identity.isAnime ? analyzeAnimeScope(identity) : undefined;
  const dynamicIsSpecial =
    discoveredContentKind === "ova" ||
    discoveredContentKind === "ona" ||
    discoveredContentKind === "special" ||
    discoveredContentKind === "compilation";
  const dynamicIsLaterSeason = Boolean(anilistData?.hasPrequel) && discoveredContentKind !== "anime_movie";
  const dynamicRequiresSeasonArtwork =
    Boolean(animeScope?.requiresSeasonArtwork) || dynamicIsLaterSeason || dynamicIsSpecial;

  // Bounded strict TMDB bridge for anime movies and standalone/Season 1 anime (logos, 16:9 backdrops, HD art).
  // For /thumbnail requests, skip the 3-step TMDB search bridge if TVDB or Kitsu already found a valid still.
  const skipTmdbBridgeForStill =
    wantsEpisodeStill && allCandidates.some((c) => c.kind === "thumbnail");
  if (
    identity.isAnime &&
    !tmdbFetched &&
    !tmdbId &&
    creds.tmdbApiKey &&
    !skipTmdbBridgeForStill &&
    !dynamicIsLaterSeason &&
    !animeScope?.isLaterSeasonOrCour &&
    !dynamicIsSpecial
  ) {
    const bridgeTitle = kitsuData?.title ?? anilistData?.title;
    const bridgeOrigTitle = kitsuData?.originalTitle ?? anilistData?.originalTitle;
    const bridgeYear = releaseYear ?? kitsuData?.releaseYear ?? anilistData?.releaseYear;
    const bridgeMatch = await discoverTmdbAnimeMatch(fetchFn, creds.tmdbApiKey, {
      title: bridgeTitle,
      originalTitle: bridgeOrigTitle,
      mediaType: identity.contentType,
      releaseYear: bridgeYear,
      signal: options.signal,
    });
    if (bridgeMatch) {
      tmdbId = bridgeMatch.tmdbId;
      const tmdbRes = await fetchTmdbArtwork(
        fetchFn,
        creds.tmdbApiKey,
        bridgeMatch.tmdbId,
        identity.contentType,
        {
          seasonNumber: identity.seasonNumber,
          episodeNumber: episodeNumberForQuery,
          allowSeason1EpisodeFallback: wantsEpisodeStill,
          expectedReleaseYear: bridgeYear,
          signal: options.signal,
        },
      );
      providerStatuses.tmdb = tmdbRes.status;
      if (tmdbRes.status === "ok" && tmdbRes.data) {
        const bridgedIdentity: CanonicalContentIdentity = {
          ...validationIdentity,
          externalIds: {
            ...validationIdentity.externalIds,
            ...(identity.contentType === "movie"
              ? { tmdbMovieId: bridgeMatch.tmdbId }
              : { tmdbTvId: bridgeMatch.tmdbId }),
          },
        };
        allCandidates.push(...collectVerifiedArtworks(bridgedIdentity, tmdbRes.data));
      }
    }
  }

  // If an anime with an explicit TMDB ID was queried without a season number (e.g. `kitsu:<id>:<ep>&tmdb_id=...`)
  // and Stage 2 confirmed it is NOT a later season or special, fetch Season 1 / mapped multi-season episode stills if still missing.
  if (
    wantsEpisodeStill &&
    identity.isAnime &&
    tmdbFetched &&
    tmdbId &&
    creds.tmdbApiKey &&
    identity.externalIds.tmdbSeason === undefined &&
    identity.seasonNumber === undefined &&
    !dynamicIsLaterSeason &&
    !animeScope?.isLaterSeasonOrCour &&
    !dynamicIsSpecial &&
    allCandidates.every((c) => c.kind !== "thumbnail")
  ) {
    const epCoords = resolveTmdbEpisodeCoordinates(
      tmdbSeasons,
      undefined,
      episodeNumberForQuery!,
      true,
    );
    if (epCoords) {
      const fallbackStills = await fetchTmdbEpisodeStills(
        fetchFn,
        creds.tmdbApiKey,
        tmdbId,
        epCoords.seasonNumber,
        epCoords.episodeNumber,
        options.signal,
      );
      allCandidates.push(...fallbackStills);
    }
  }

  // Guard: for later anime seasons/cours, drop generic series posters from parent-only sources
  // if season-specific artwork is required and available.
  const targetMatchesShape = (c: ArtworkCandidate) =>
    profile.shape === "poster"
      ? c.kind === "poster"
      : profile.shape === "landscape"
        ? c.kind === "landscape" || c.kind === "backdrop"
        : profile.shape === "thumbnail"
          ? c.kind === "thumbnail"
          : c.kind === "backdrop";
  const filteredCandidates =
    dynamicRequiresSeasonArtwork &&
    allCandidates.some((c) => targetMatchesShape(c) && c.isSeasonSpecific)
      ? allCandidates.filter((c) => c.kind === "logo" || c.isSeasonSpecific)
      : allCandidates;

  if (options.trustedFallbackUrl) {
    const safeFb = validateExternalHttpsUrl(options.trustedFallbackUrl, TRUSTED_ARTWORK_HOSTS);
    if (safeFb) {
      filteredCandidates.push({
        source: "unifiedmeta",
        kind: profile.shape === "landscape" ? "landscape" : "poster",
        url: safeFb.href,
        language: null,
        // External fallback thumbs (Cinemeta/Kitsu) almost always carry baked titles.
        isTextless: false,
        titleIdentityVerified: true,
      });
    }
  }

  const enrichedIdentity: CanonicalContentIdentity = {
    ...identity,
    originalLanguage,
    releaseYear,
  };

  const ranked = rankArtworkCandidates(filteredCandidates, enrichedIdentity, profile);
  const logos = allCandidates.filter((c) => c.kind === "logo" && c.titleIdentityVerified);
  let selected = ranked.primary;

  // Never serve an unlabelled blank textless portrait poster when zero verified logos exist.
  if (
    profile.shape === "poster" &&
    selected?.isTextless === true &&
    resolveLogoSelection(logos, enrichedIdentity, profile, { selectedArtwork: selected }).action === "no_logo"
  ) {
    const titledFallback = ranked.ranked.find((c) => c.isTextless === false);
    if (titledFallback) selected = titledFallback;
  }

  return {
    selected,
    candidates: ranked.ranked,
    logos,
    originalLanguage,
    releaseYear,
    providerStatuses,
  };
}
