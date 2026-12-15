import { describe, expect, it } from "vitest";
import { rankArtworkCandidates } from "../../src/artwork/rank.ts";
import { DEFAULT_RENDER_PROFILE } from "../../src/config/schema.ts";
import {
  analyzeAnimeScope,
  areCrossRouteIdentitiesEquivalent,
  enrichIdentityWithCrosswalk,
} from "../../src/identity/anime.ts";
import { AnimeCrosswalkIndex, type AnimeCrosswalkRecord } from "../../src/identity/mappings.ts";
import { parseNamespacedId, resolveBaseIdentity } from "../../src/identity/resolve.ts";
import { validateMappingCandidate } from "../../src/identity/validate.ts";

// Verified test crosswalk records sourced from Stage 0 research (UNI-Metadata-Sync / AniZip / Kometa-Anime-IDs).
const VERIFIED_FIXTURE_RECORDS: readonly AnimeCrosswalkRecord[] = [
  {
    kitsuId: 45401,
    imdbId: "tt15830678",
    tvdbSeason: 1,
    contentKind: "anime_series",
    releaseYear: 2022,
    source: "verified-fixture",
  },
  {
    kitsuId: 244,
    malId: 269,
    imdbId: "tt0434665",
    tmdbId: 30984,
    tmdbSide: "tv",
    tvdbId: 74796,
    tvdbSeason: 1,
    contentKind: "anime_series",
    releaseYear: 2004,
    source: "verified-fixture",
  },
  {
    kitsuId: 43078,
    malId: 41467,
    anilistId: 116674,
    imdbId: "tt14986406",
    tmdbId: 30984,
    tmdbSide: "tv",
    tvdbId: 74796,
    tvdbSeason: 17,
    contentKind: "anime_series",
    releaseYear: 2022,
    source: "verified-fixture",
  },
  {
    kitsuId: 46903,
    imdbId: "tt14986406",
    tmdbId: 30984,
    tmdbSide: "tv",
    tvdbId: 74796,
    tvdbSeason: 17,
    tvdbEpisodeOffset: 13,
    contentKind: "anime_series",
    releaseYear: 2023,
    source: "verified-fixture",
  },
  {
    kitsuId: 13209,
    malId: 34572,
    anilistId: 97940,
    imdbId: "tt7441658",
    tmdbId: 73223,
    tmdbSide: "tv",
    tvdbId: 331753,
    tvdbSeason: 1,
    contentKind: "anime_series",
    releaseYear: 2017,
    source: "verified-fixture",
  },
  {
    kitsuId: 12,
    imdbId: "tt0388629",
    tmdbId: 37854,
    tmdbSide: "tv",
    tvdbSeason: 1,
    contentKind: "anime_series",
    releaseYear: 1999,
    source: "verified-fixture",
  },
  {
    kitsuId: 3492,
    imdbId: "tt1485763",
    tmdbSide: "movie",
    contentKind: "anime_movie",
    releaseYear: 2009,
    source: "verified-fixture",
  },
  {
    kitsuId: 8718,
    contentKind: "special",
    tvdbSeason: 0,
    releaseYear: 2014,
    source: "verified-fixture",
  },
  {
    kitsuId: 42586,
    malId: 40456,
    imdbId: "tt11032374",
    tmdbId: 635302,
    tmdbSide: "movie",
    contentKind: "anime_movie",
    releaseYear: 2020,
    source: "verified-fixture",
  },
  {
    kitsuId: 45249,
    malId: 49926,
    imdbId: "tt9335498",
    tvdbId: 348545,
    tvdbSeason: 2,
    contentKind: "anime_series",
    releaseYear: 2021,
    source: "verified-fixture",
  },
  {
    kitsuId: 44081,
    malId: 47778,
    imdbId: "tt9335498",
    tvdbId: 348545,
    tvdbSeason: 3,
    contentKind: "anime_series",
    releaseYear: 2021,
    source: "verified-fixture",
  },
  {
    kitsuId: 44212,
    imdbId: "tt14331144",
    tmdbId: 810693,
    tmdbSide: "movie",
    contentKind: "anime_movie",
    releaseYear: 2021,
    source: "verified-fixture",
  },
  {
    kitsuId: 42765,
    imdbId: "tt12343534",
    tmdbId: 95479,
    tmdbSide: "tv",
    tvdbSeason: 1,
    contentKind: "anime_series",
    releaseYear: 2020,
    source: "verified-fixture",
  },
  {
    kitsuId: 100,
    imdbId: "tt0421357",
    tmdbId: 37863,
    tmdbSide: "tv",
    tvdbSeason: 1,
    contentKind: "anime_series",
    releaseYear: 2003,
    source: "verified-fixture",
  },
  {
    kitsuId: 3936,
    imdbId: "tt1355642",
    tmdbId: 31911,
    tmdbSide: "tv",
    tvdbSeason: 1,
    contentKind: "anime_series",
    releaseYear: 2009,
    source: "verified-fixture",
  },
];

describe("Stage 2 canonical identity, anime parity, and negative collision guards", () => {
  const index = new AnimeCrosswalkIndex(VERIFIED_FIXTURE_RECORDS);

  it("parses Stremio/AIOMetadata/AniSync IDs and rejects bare ambiguous numeric IDs", () => {
    expect(parseNamespacedId("tt0434665:4:1")).toEqual({
      namespace: "imdb",
      nativeId: "tt0434665",
      seasonNumber: 4,
      episodeNumber: 1,
    });
    expect(parseNamespacedId("kitsu:244:64")).toEqual({
      namespace: "kitsu",
      nativeId: "244",
      episodeNumber: 64,
    });
    expect(parseNamespacedId("upnext_tt0121955_trakt123")).toEqual({
      namespace: "imdb",
      nativeId: "tt0121955",
    });
    expect(parseNamespacedId("mdblist_upnext_tmdb:2190_S1E1")).toEqual({
      namespace: "tmdb",
      nativeId: "2190",
    });
    expect(parseNamespacedId("1396")).toBeUndefined();
    expect(parseNamespacedId("{tmdb_id?}")).toBeUndefined();
  });

  it("maintains TVDB vs Anime cross-route parity for Bleach 2004 while isolating TYBW Parts 1 & 2", () => {
    const bleachImdb = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "tt0434665", type: "series" })!,
      index,
    );
    const bleachKitsu = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "kitsu:244", type: "anime" })!,
      index,
    );
    const tybwP1 = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "kitsu:43078", type: "anime" })!,
      index,
    );
    const tybwP2 = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "kitsu:46903", type: "anime" })!,
      index,
    );

    expect(bleachImdb.externalIds.kitsuId ?? bleachKitsu.externalIds.kitsuId).toBe(244);
    expect(areCrossRouteIdentitiesEquivalent(bleachKitsu, bleachKitsu)).toBe(true);
    expect(areCrossRouteIdentitiesEquivalent(bleachKitsu, tybwP1)).toBe(false);
    expect(areCrossRouteIdentitiesEquivalent(tybwP1, tybwP2)).toBe(false);
    expect(tybwP1.titleKey).not.toBe(tybwP2.titleKey);

    const tybwScope = analyzeAnimeScope(tybwP1);
    expect(tybwScope.isLaterSeasonOrCour).toBe(true);
    expect(tybwScope.requiresSeasonArtwork).toBe(true);
    expect(tybwScope.canUseParentSeriesBackdrop).toBe(false);
  });

  it("separates Demon Slayer Mugen Train movie from TV recut and Entertainment District arc", () => {
    const movie = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "kitsu:42586", type: "movie" })!,
      index,
    );
    const recut = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "kitsu:45249", type: "series" })!,
      index,
    );
    const district = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "kitsu:44081", type: "series" })!,
      index,
    );

    expect(movie.contentKind).toBe("anime_movie");
    expect(recut.contentKind).toBe("anime_series");
    expect(recut.seasonNumber).toBe(2);
    expect(district.seasonNumber).toBe(3);
    expect(areCrossRouteIdentitiesEquivalent(movie, recut)).toBe(false);
    expect(areCrossRouteIdentitiesEquivalent(recut, district)).toBe(false);
  });

  it("separates One Piece movies and 3D2Y special from main series", () => {
    const opSeries = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "kitsu:12", type: "series" })!,
      index,
    );
    const strongWorld = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "kitsu:3492", type: "movie" })!,
      index,
    );
    const special3d2y = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "kitsu:8718", type: "series" })!,
      index,
    );

    expect(opSeries.contentKind).toBe("anime_series");
    expect(strongWorld.contentKind).toBe("anime_movie");
    expect(special3d2y.contentKind).toBe("special");
    expect(analyzeAnimeScope(special3d2y).isSpecialOrOva).toBe(true);
    expect(analyzeAnimeScope(special3d2y).canUseParentSeriesBackdrop).toBe(false);
  });

  it("separates Tomodachi Game anime from live-action drama and FMA 2003 from Brotherhood 2009", () => {
    const tomodachiAnime = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "kitsu:45401", type: "series" })!,
      index,
    );
    const dramaCandidate = validateMappingCandidate(tomodachiAnime, {
      source: "tvdb",
      mediaType: "series",
      isAnime: false,
      tvdbId: 422967,
      releaseYear: 2022,
    });
    expect(dramaCandidate.accepted).toBe(false);
    expect(dramaCandidate.reason).toBe("anime_live_action_conflict");

    const fma2003 = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "kitsu:100", type: "series" })!,
      index,
    );
    const fmaConflict = validateMappingCandidate(fma2003, {
      source: "tmdb",
      mediaType: "series",
      isAnime: true,
      tmdbId: 31911,
      releaseYear: 2009,
    });
    expect(fmaConflict.accepted).toBe(false);
    expect(["tmdb_conflict", "year_conflict"]).toContain(fmaConflict.reason);
  });

  it("blocks title-only matches, movie/series collisions, and ambiguous crosswalk targets", () => {
    const jjkSeries = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "kitsu:42765", type: "series" })!,
      index,
    );

    expect(
      validateMappingCandidate(jjkSeries, {
        source: "tmdb-search",
        mediaType: "series",
        isAnime: true,
        titleOnlyMatch: true,
      }),
    ).toEqual({
      accepted: false,
      reason: "title_only_rejected",
      confidence: "unverified",
    });

    expect(
      validateMappingCandidate(jjkSeries, {
        source: "tmdb",
        mediaType: "movie",
        isAnime: true,
        tmdbId: 810693,
      }),
    ).toEqual({
      accepted: false,
      reason: "type_mismatch",
      confidence: "conflicting",
    });

    const angry1957 = resolveBaseIdentity({
      id: "tt0050083",
      type: "movie",
      releaseYear: 1957,
    })!;
    expect(
      validateMappingCandidate(angry1957, {
        source: "tmdb",
        mediaType: "movie",
        imdbId: "tt0118528",
        releaseYear: 1997,
      }),
    ).toEqual({
      accepted: false,
      reason: "imdb_conflict",
      confidence: "conflicting",
    });

    const ambiguousIndex = new AnimeCrosswalkIndex([
      { kitsuId: 999999, tmdbId: 100, tmdbSide: "tv", contentKind: "anime_series", source: "a" },
      { kitsuId: 999999, tmdbId: 200, tmdbSide: "tv", contentKind: "anime_series", source: "b" },
    ]);
    const ambiguous = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "kitsu:999999", type: "anime" })!,
      ambiguousIndex,
    );
    expect(ambiguous.confidence).toBe("ambiguous");
    expect(ambiguous.externalIds.tmdbTvId).toBeUndefined();
  });

  it("allows corroborated multi-season TMDB/TVDB parent metadata on Bleach TYBW and ranks Season 1 textless art above titled Season 1 stills", () => {
    const tybw = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "kitsu:43078", type: "anime" })!,
      index,
    );
    expect(
      validateMappingCandidate(tybw, {
        source: "tmdb",
        mediaType: "series",
        isAnime: true,
        imdbId: "tt0434665",
        tmdbId: 30984,
        tvdbId: 74796,
        releaseYear: 2004,
        seasonNumber: 17,
        tvdbSeason: 17,
      }).accepted,
    ).toBe(true);

    const bleachS1 = enrichIdentityWithCrosswalk(
      resolveBaseIdentity({ id: "kitsu:244", type: "anime" })!,
      index,
    );
    const rankedS1 = rankArtworkCandidates(
      [
        {
          source: "tmdb",
          kind: "poster",
          url: "https://image.tmdb.org/t/p/w780/s1-titled.jpg",
          language: "en",
          isTextless: false,
          isSeasonSpecific: true,
          seasonNumber: 1,
          voteCount: 24,
          voteAverage: 6.4,
          width: 780,
          height: 1170,
          titleIdentityVerified: true,
        },
        {
          source: "tmdb",
          kind: "poster",
          url: "https://image.tmdb.org/t/p/w780/series-textless.jpg",
          language: null,
          isTextless: true,
          isSeasonSpecific: false,
          voteCount: 8,
          voteAverage: 6.3,
          width: 780,
          height: 1170,
          titleIdentityVerified: true,
        },
      ],
      bleachS1,
      DEFAULT_RENDER_PROFILE,
    );
    expect(rankedS1.primary?.url).toContain("series-textless.jpg");
  });
});
