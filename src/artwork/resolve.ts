import type { RenderProfile } from "../config/schema.ts";
import { analyzeAnimeScope } from "../identity/anime.ts";
import type { CanonicalContentIdentity } from "../identity/types.ts";
import { validateMappingCandidate } from "../identity/validate.ts";
import { fetchAniListArtwork } from "../providers/anilist.ts";
import { fetchFanartArtwork } from "../providers/fanart.ts";
import { fetchKitsuArtwork } from "../providers/kitsu.ts";
import { fetchTmdbArtwork, findTmdbByImdb } from "../providers/tmdb.ts";
import { fetchTvdbArtwork } from "../providers/tvdb.ts";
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
    tvdbSeason: data.source === "tvdb" || data.source === "tmdb" ? identity.externalIds.tvdbSeason : undefined,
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

  // Bounded lookup: resolve IMDb -> TMDB only when TMDB ID is missing and TMDB key exists.
  if (!tmdbId && identity.externalIds.imdbId && creds.tmdbApiKey) {
    const found = await findTmdbByImdb(
      fetchFn,
      creds.tmdbApiKey,
      identity.externalIds.imdbId,
      identity.contentType,
      options.signal,
    );
    providerStatuses.tmdb_find = found.status;
    if (found.status === "ok" && found.data) {
      tmdbId = found.data.tmdbId;
    }
  }

  const tasks: Array<Promise<void>> = [];

  // Bounded fan-out: query at most the relevant providers for this identity/profile.
  if (tmdbId && creds.tmdbApiKey) {
    tasks.push(
      fetchTmdbArtwork(fetchFn, creds.tmdbApiKey, tmdbId, identity.contentType, {
        seasonNumber: identity.seasonNumber,
        episodeNumber: identity.episode?.episodeNumber,
        signal: options.signal,
      }).then((res) => {
        providerStatuses.tmdb = res.status;
        if (res.status === "ok" && res.data) {
          originalLanguage ??= res.data.originalLanguage;
          releaseYear ??= res.data.releaseYear;
          allCandidates.push(...collectVerifiedArtworks(identity, res.data));
        }
      }),
    );
  }

  const tvdbId =
    identity.contentType === "movie"
      ? identity.externalIds.tvdbMovieId
      : identity.externalIds.tvdbSeriesId;
  if (tvdbId && creds.tvdbApiKey) {
    tasks.push(
      fetchTvdbArtwork(fetchFn, creds.tvdbApiKey, tvdbId, identity.contentType, {
        seasonNumber: identity.externalIds.tvdbSeason ?? identity.seasonNumber,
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

  let kitsuProducedArtwork = false;
  if (identity.isAnime && identity.externalIds.kitsuId) {
    tasks.push(
      fetchKitsuArtwork(fetchFn, identity.externalIds.kitsuId, options.signal).then((res) => {
        providerStatuses.kitsu = res.status;
        if (res.status === "ok" && res.data) {
          originalLanguage ??= res.data.originalLanguage;
          releaseYear ??= res.data.releaseYear;
          const verified = collectVerifiedArtworks(identity, res.data);
          if (verified.length > 0) kitsuProducedArtwork = true;
          allCandidates.push(...verified);
        }
      }),
    );
  }

  // Fanart is only fetched when explicitly preferred or when a key is present and logos/art need it.
  const fanartLookupId =
    identity.contentType === "movie"
      ? (identity.externalIds.imdbId ?? (tmdbId ? String(tmdbId) : undefined))
      : tvdbId
        ? String(tvdbId)
        : undefined;
  const wantsFanart =
    profile.animePosterSource === "fanart" ||
    profile.animeProviderSource === "fanart" ||
    profile.shape === "logo";
  if (wantsFanart && fanartLookupId && creds.fanartApiKey) {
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

  // Bounded AniList fallback if Kitsu wasn't available, failed, or returned no artwork.
  if (
    identity.isAnime &&
    !kitsuProducedArtwork &&
    (identity.externalIds.anilistId || identity.externalIds.malId)
  ) {
    const res = await fetchAniListArtwork(
      fetchFn,
      {
        anilistId: identity.externalIds.anilistId,
        malId: identity.externalIds.malId,
      },
      options.signal,
    );
    providerStatuses.anilist = res.status;
    if (res.status === "ok" && res.data) {
      originalLanguage ??= res.data.originalLanguage;
      releaseYear ??= res.data.releaseYear;
      allCandidates.push(...collectVerifiedArtworks(identity, res.data));
    }
  }

  // Guard: for later anime seasons/cours, drop generic series backdrops from parent-only sources
  // if season-specific artwork is required and available.
  const animeScope = identity.isAnime ? analyzeAnimeScope(identity) : undefined;
  const targetMatchesShape = (c: ArtworkCandidate) =>
    profile.shape === "poster"
      ? c.kind === "poster"
      : profile.shape === "landscape"
        ? c.kind === "landscape" || c.kind === "backdrop"
        : c.kind === "backdrop";
  const filteredCandidates =
    animeScope?.requiresSeasonArtwork &&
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

  return {
    selected: ranked.primary,
    candidates: ranked.ranked,
    logos,
    originalLanguage,
    releaseYear,
    providerStatuses,
  };
}
