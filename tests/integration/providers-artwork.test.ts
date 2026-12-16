import { describe, expect, it } from "vitest";
import { selectSafeFallback } from "../../src/artwork/fallback.ts";
import { rankArtworkCandidates } from "../../src/artwork/rank.ts";
import { resolveArtworkForIdentity } from "../../src/artwork/resolve.ts";
import { DEFAULT_RENDER_PROFILE } from "../../src/config/schema.ts";
import { resolveBaseIdentity } from "../../src/identity/resolve.ts";
import { resolveLogoSelection } from "../../src/logos/resolve.ts";
import { __resetAniListCooldownForTest } from "../../src/providers/anilist.ts";
import { discoverTmdbAnimeMatch } from "../../src/providers/anime-bridge.ts";
import { handleArtworkRequest } from "../../src/routes/artwork.ts";
import { __resetTvdbTokenCacheForTest } from "../../src/providers/tvdb.ts";
import { createSolidRgbaPng } from "../../src/render/png-fixture.ts";
import { redactUrlSecrets, validateExternalHttpsUrl } from "../../src/shared/http.ts";

describe("Stage 3 provider adapters, artwork ranking, and fallback", () => {
  it("redacts secrets in URLs and rejects SSRF / non-HTTPS targets", () => {
    const redacted = redactUrlSecrets(
      new URL("https://api.themoviedb.org/3/movie/10?api_key=SECRET123&language=en"),
    );
    expect(redacted).not.toContain("SECRET123");
    expect(redacted).toContain("REDACTED");

    expect(validateExternalHttpsUrl("http://image.tmdb.org/p.jpg")).toBeUndefined();
    expect(validateExternalHttpsUrl("https://127.0.0.1/p.jpg")).toBeUndefined();
    expect(validateExternalHttpsUrl("https://192.168.1.5/p.jpg")).toBeUndefined();
    expect(validateExternalHttpsUrl("https://metadata.internal/p.jpg")).toBeUndefined();
    expect(validateExternalHttpsUrl("https://image.tmdb.org/t/p/w500/abc.jpg")?.hostname).toBe(
      "image.tmdb.org",
    );
  });

  it("prefers season-specific artwork over generic Season 1 parent artwork for anime split cours", () => {
    const tybw = resolveBaseIdentity({
      id: "kitsu:43078",
      type: "anime",
      season: 17,
      tvdbId: "74796",
      tmdbId: "30984",
    })!;

    const ranked = rankArtworkCandidates(
      [
        {
          source: "tvdb",
          kind: "poster",
          url: "https://artworks.thetvdb.com/banners/posters/74796-s1.jpg",
          language: "eng",
          isSeasonSpecific: false,
          width: 680,
          height: 1000,
          titleIdentityVerified: true,
        },
        {
          source: "tvdb",
          kind: "poster",
          url: "https://artworks.thetvdb.com/banners/seasons/74796-17.jpg",
          language: "eng",
          isSeasonSpecific: true,
          seasonNumber: 17,
          width: 680,
          height: 1000,
          titleIdentityVerified: true,
        },
      ],
      tybw,
      DEFAULT_RENDER_PROFILE,
    );

    expect(ranked.primary?.url).toContain("74796-17.jpg");
  });

  it("preserves original-language posters for Bengali/international cinema when useOriginalArt is enabled", () => {
    const bengaliFilm = resolveBaseIdentity({
      id: "tt0048473",
      type: "movie",
      originalLanguage: "bn",
      releaseYear: 1955,
    })!;

    const ranked = rankArtworkCandidates(
      [
        {
          source: "tmdb",
          kind: "poster",
          url: "https://image.tmdb.org/t/p/w780/en-poster.jpg",
          language: "en",
          width: 780,
          height: 1170,
          voteAverage: 7.5,
          titleIdentityVerified: true,
        },
        {
          source: "tmdb",
          kind: "poster",
          url: "https://image.tmdb.org/t/p/w780/bn-poster.jpg",
          language: "bn",
          width: 780,
          height: 1170,
          voteAverage: 7.2,
          titleIdentityVerified: true,
        },
      ],
      bengaliFilm,
      { ...DEFAULT_RENDER_PROFILE, useOriginalArt: true },
    );

    expect(ranked.primary?.url).toContain("bn-poster.jpg");
  });

  it("resolves mocked TMDB, TVDB, and Kitsu artwork while surviving 429/timeout failures", async () => {
    __resetTvdbTokenCacheForTest();
    __resetAniListCooldownForTest();

    const mockFetch = async (url: URL) => {
      if (url.hostname === "api4.thetvdb.com" && url.pathname === "/v4/login") {
        return Response.json({ data: { token: "tvdb-jwt" } });
      }
      if (url.hostname === "api4.thetvdb.com" && url.pathname.includes("/series/331753")) {
        return Response.json({
          data: {
            name: "Black Clover",
            originalLanguage: "jpn",
            year: "2017",
            seasons: [{ id: 10, number: 1, type: { type: "official" } }],
            artworks: [
              {
                image: "https://artworks.thetvdb.com/banners/posters/331753-1.jpg",
                type: 2,
                language: "eng",
                width: 680,
                height: 1000,
                score: 9000,
                seasonId: 10,
              },
            ],
          },
        });
      }
      if (url.hostname === "api.themoviedb.org") {
        return new Response("Rate limited", { status: 429, headers: { "retry-after": "30" } });
      }
      if (url.hostname === "kitsu.app") {
        return Response.json({
          data: {
            id: "13209",
            attributes: {
              canonicalTitle: "Black Clover",
              subtype: "TV",
              startDate: "2017-10-03",
              posterImage: { large: "https://media.kitsu.app/anime/poster_images/13209/large.jpg" },
            },
          },
        });
      }
      return new Response("Not found", { status: 404 });
    };

    const blackClover = resolveBaseIdentity({
      id: "kitsu:13209",
      type: "anime",
      tvdbId: "331753",
      tmdbId: "73223",
      season: 1,
      releaseYear: 2017,
    })!;

    const resolved = await resolveArtworkForIdentity(
      mockFetch,
      blackClover,
      DEFAULT_RENDER_PROFILE,
      { tmdbApiKey: "t-key", tvdbApiKey: "v-key" },
    );

    expect(resolved.providerStatuses.tmdb).toBe("rate_limited");
    expect(resolved.providerStatuses.tvdb).toBe("ok");
    expect(resolved.providerStatuses.kitsu).toBe("ok");
    expect(resolved.selected?.source).toBe("tvdb");
    expect(resolved.selected?.url).toBe("https://artworks.thetvdb.com/banners/posters/331753-1.jpg");
  });

  it("blocks self-redirect fallback loops and falls back cleanly", () => {
    const loop = selectSafeFallback({
      trustedFallbackUrl: "https://poster.example.com/poster?id=tt1",
      selfOrigin: "https://poster.example.com",
      permanent: false,
      reason: "provider_timeout",
    });
    expect(loop.type).toBe("error");
    expect(loop.status).toBe(503);

    const safe = selectSafeFallback({
      trustedFallbackUrl: "https://image.tmdb.org/t/p/w500/safe.jpg",
      selfOrigin: "https://poster.example.com",
      permanent: true,
      reason: "artwork_unavailable",
    });
    expect(safe.type).toBe("redirect");
    expect(safe.status).toBe(302);
    expect(safe.cacheControl).toBe("public, max-age=300, stale-while-revalidate=300");
  });

  it("prevents double-logo overlap on trusted fallback posters and prefers voted textless TMDB art", async () => {
    const movie = resolveBaseIdentity({
      id: "tmdb:27205",
      tmdbId: "27205",
      type: "movie",
      originalLanguage: "en",
      releaseYear: 2010,
    })!;

    const fallbackArt = await resolveArtworkForIdentity(
      async () => new Response("Not Found", { status: 404 }),
      movie,
      DEFAULT_RENDER_PROFILE,
      {},
      { trustedFallbackUrl: "https://images.metahub.space/poster/medium/tt1375666/img" },
    );
    expect(fallbackArt.selected?.source).toBe("unifiedmeta");
    expect(fallbackArt.selected?.isTextless).toBe(false);

    const logoDecision = resolveLogoSelection(
      [
        {
          source: "tmdb",
          kind: "logo",
          url: "https://image.tmdb.org/t/p/w500/inception-logo.png",
          language: "en",
          width: 400,
          height: 120,
          titleIdentityVerified: true,
        },
      ],
      movie,
      DEFAULT_RENDER_PROFILE,
      { selectedArtwork: fallbackArt.selected },
    );
    expect(logoDecision.action).toBe("keep_original_artwork");

    const ranked = rankArtworkCandidates(
      [
        {
          source: "tmdb",
          kind: "poster",
          url: "https://image.tmdb.org/t/p/w780/unvoted-titled.jpg",
          language: null,
          isTextless: true,
          voteCount: 0,
          voteAverage: 10,
          width: 1000,
          height: 1500,
          titleIdentityVerified: true,
        },
        {
          source: "tmdb",
          kind: "poster",
          url: "https://image.tmdb.org/t/p/w780/voted-textless.jpg",
          language: null,
          isTextless: true,
          voteCount: 8,
          voteAverage: 5.8,
          width: 1000,
          height: 1500,
          titleIdentityVerified: true,
        },
      ],
      movie,
      DEFAULT_RENDER_PROFILE,
    );
    expect(ranked.primary?.url).toContain("voted-textless.jpg");

    const landscapeRanked = rankArtworkCandidates(
      [
        {
          source: "tmdb",
          kind: "backdrop",
          url: "https://image.tmdb.org/t/p/w1280/en-titled-bg.jpg",
          language: "en",
          isTextless: false,
          voteCount: 5,
          voteAverage: 6.5,
          titleIdentityVerified: true,
        },
        {
          source: "tmdb",
          kind: "backdrop",
          url: "https://image.tmdb.org/t/p/w1280/clean-bg.jpg",
          language: null,
          isTextless: true,
          voteCount: 4,
          voteAverage: 6.0,
          titleIdentityVerified: true,
        },
      ],
      movie,
      { ...DEFAULT_RENDER_PROFILE, shape: "landscape", useOriginalArt: true },
    );
    expect(landscapeRanked.primary?.url).toContain("clean-bg.jpg");
  });

  it("chains Kitsu mappings dynamically to AniList and verified TMDB anime entries while guarding sequels", async () => {
    __resetAniListCooldownForTest();
    const mockFetch = async (url: URL) => {
      if (url.hostname === "kitsu.app" && url.pathname === "/api/edge/anime/1") {
        return Response.json({
          data: {
            id: "1",
            attributes: {
              canonicalTitle: "Cowboy Bebop",
              titles: { ja_jp: "カウボーイビバップ" },
              subtype: "TV",
              startDate: "1998-04-03",
              posterImage: { large: "https://media.kitsu.app/anime/poster_images/1/large.jpg" },
            },
          },
          included: [
            { type: "mappings", attributes: { externalSite: "thetvdb", externalId: "76885" } },
            { type: "mappings", attributes: { externalSite: "anilist/anime", externalId: "1" } },
          ],
        });
      }
      if (url.hostname === "graphql.anilist.co") {
        return Response.json({
          data: {
            Media: {
              id: 1,
              format: "TV",
              title: { english: "Cowboy Bebop", romaji: "Cowboy Bebop" },
              startDate: { year: 1998, month: 4, day: 3 },
              coverImage: { extraLarge: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/1.jpg" },
              relations: { edges: [] },
            },
          },
        });
      }
      if (url.hostname === "api.themoviedb.org" && url.pathname === "/3/search/tv") {
        return Response.json({
          results: [
            {
              id: 30991,
              name: "Cowboy Bebop",
              original_name: "カウボーイビバップ",
              original_language: "ja",
              first_air_date: "1998-04-03",
              genre_ids: [16, 10759],
            },
          ],
        });
      }
      if (url.hostname === "api.themoviedb.org" && url.pathname === "/3/tv/30991") {
        return Response.json({
          id: 30991,
          name: "Cowboy Bebop",
          original_language: "ja",
          first_air_date: "1998-04-03",
          genres: [{ id: 16 }],
          images: {
            posters: [{ file_path: "/bebop-clean.jpg", iso_639_1: null, vote_count: 6, vote_average: 6.2 }],
            logos: [{ file_path: "/bebop-logo.png", iso_639_1: "en", width: 500, height: 150 }],
          },
        });
      }
      return new Response("Not Found", { status: 404 });
    };

    const bebop = resolveBaseIdentity({ id: "kitsu:1", type: "anime" })!;
    const out = await resolveArtworkForIdentity(
      mockFetch,
      bebop,
      DEFAULT_RENDER_PROFILE,
      { tmdbApiKey: "t-key" },
    );

    expect(out.providerStatuses.kitsu).toBe("ok");
    expect(out.providerStatuses.anilist).toBe("ok");
    expect(out.providerStatuses.tmdb).toBe("ok");
    expect(out.selected?.url).toContain("bebop-clean.jpg");
    expect(out.logos.length).toBeGreaterThan(0);

    const tvdbVsTmdb = rankArtworkCandidates(
      [
        {
          source: "tmdb",
          kind: "poster",
          url: "https://image.tmdb.org/t/p/w780/tmdb-voted.jpg",
          language: null,
          isTextless: true,
          voteCount: 25,
          voteAverage: 6.5,
          width: 1000,
          height: 1500,
          titleIdentityVerified: true,
        },
        {
          source: "tvdb",
          kind: "poster",
          url: "https://artworks.thetvdb.com/banners/posters/76885-clean.jpg",
          language: null,
          isTextless: true,
          width: 680,
          height: 1000,
          providerScore: 100000,
          titleIdentityVerified: true,
        },
      ],
      bebop,
      { ...DEFAULT_RENDER_PROFILE, animePosterSource: "tvdb" },
    );
    expect(tvdbVsTmdb.primary?.source).toBe("tvdb");
  });

  it("bridges direct tvdb:<id> series requests to TMDB, promotes titled poster if zero logos exist, and falls back to originalTitle in anime bridge", async () => {
    const tvdbOnlyFetch = async (url: URL) => {
      if (url.hostname === "api.themoviedb.org" && url.pathname === "/3/find/76885") {
        return Response.json({
          tv_results: [{ id: 30991 }],
        });
      }
      if (url.hostname === "api.themoviedb.org" && url.pathname === "/3/tv/30991") {
        return Response.json({
          id: 30991,
          name: "Cowboy Bebop",
          original_language: "ja",
          first_air_date: "1998-04-03",
          genres: [{ id: 16 }],
          images: {
            posters: [
              { file_path: "/clean-no-logo.jpg", iso_639_1: null, vote_count: 10, vote_average: 7.0 },
              { file_path: "/titled-en.jpg", iso_639_1: "en", vote_count: 8, vote_average: 6.5 },
            ],
            logos: [],
          },
        });
      }
      return new Response("Not Found", { status: 404 });
    };

    const byTvdb = resolveBaseIdentity({ id: "tvdb:76885", type: "series" })!;
    const tvdbRes = await resolveArtworkForIdentity(
      tvdbOnlyFetch,
      byTvdb,
      DEFAULT_RENDER_PROFILE,
      { tmdbApiKey: "t-key" },
    );
    expect(tvdbRes.providerStatuses.tmdb_find_tvdb).toBe("ok");
    // Since logos=[] -> no_logo, blank textless poster must be replaced by titled poster
    expect(tvdbRes.selected?.url).toContain("titled-en.jpg");

    const queriesSeen: string[] = [];
    const bridgeOrigMatch = await discoverTmdbAnimeMatch(
      async (url) => {
        const q = url.searchParams.get("query") ?? "";
        queriesSeen.push(q);
        if (q === "劇場版「鬼滅の刃」無限列車編") {
          return Response.json({
            results: [
              {
                id: 635302,
                title: "Demon Slayer -Kimetsu no Yaiba- The Movie: Mugen Train",
                original_title: "劇場版「鬼滅の刃」無限列車編",
                original_language: "ja",
                release_date: "2020-10-16",
                genre_ids: [16, 28],
              },
            ],
          });
        }
        return Response.json({ results: [] });
      },
      "t-key",
      {
        title: "Demon Slayer Mugen Train Localized",
        originalTitle: "劇場版「鬼滅の刃」無限列車編",
        mediaType: "movie",
        releaseYear: 2020,
      },
    );
    expect(queriesSeen).toEqual(["Demon Slayer Mugen Train Localized", "劇場版「鬼滅の刃」無限列車編"]);
    expect(bridgeOrigMatch?.tmdbId).toBe(635302);
  });

  it("rejects low-voted mis-tagged TMDB null promo posters (Infinity Castle) and prevents blank uoa/uncomposited Conan posters", () => {
    const ic = resolveBaseIdentity({ id: "tmdb:1311031", type: "movie" })!;
    const icRanked = rankArtworkCandidates(
      [
        {
          source: "tmdb",
          kind: "poster",
          url: "https://image.tmdb.org/t/p/w780/vJpkOAjW84OZO4CGYKGmHKjVosc.jpg",
          language: null,
          isTextless: true,
          voteCount: 2,
          voteAverage: 3.334,
          width: 2000,
          height: 3000,
          titleIdentityVerified: true,
        },
        {
          source: "tmdb",
          kind: "poster",
          url: "https://image.tmdb.org/t/p/w780/fWVSwgjpT2D78VUh6X8UBd2rorW.jpg",
          language: "en",
          isTextless: false,
          voteCount: 11,
          voteAverage: 9.106,
          width: 2000,
          height: 3000,
          titleIdentityVerified: true,
        },
      ],
      ic,
      DEFAULT_RENDER_PROFILE,
    );
    expect(icRanked.primary?.url).toContain("fWVSwgjpT2D78VUh6X8UBd2rorW.jpg");

    const fmaB = resolveBaseIdentity({ id: "tmdb:31911", type: "series" })!;
    const fmaRanked = rankArtworkCandidates(
      [
        {
          source: "tmdb",
          kind: "poster",
          url: "https://image.tmdb.org/t/p/w780/iAld03IP69UEpqQbVWoRBvjqkqX.jpg",
          language: null,
          isTextless: true,
          voteCount: 6,
          voteAverage: 6.722,
          width: 2000,
          height: 2817,
          titleIdentityVerified: true,
        },
        {
          source: "tmdb",
          kind: "poster",
          url: "https://image.tmdb.org/t/p/w780/5ZFUEOULaVml7pQuXxhpR2SmVUw.jpg",
          language: "en",
          isTextless: false,
          voteCount: 21,
          voteAverage: 5.024,
          width: 1000,
          height: 1500,
          titleIdentityVerified: true,
        },
      ],
      fmaB,
      DEFAULT_RENDER_PROFILE,
    );
    expect(fmaRanked.primary?.url).toContain("iAld03IP69UEpqQbVWoRBvjqkqX.jpg");

    const conan = resolveBaseIdentity({ id: "tvdb:72454", type: "series", originalLanguage: "ja" })!;
    const uoaRanked = rankArtworkCandidates(
      [
        {
          source: "tvdb",
          kind: "poster",
          url: "https://artworks.thetvdb.com/banners/v4/series/72454/posters/6533bc928dbb9.jpg",
          language: null,
          isTextless: true,
          providerScore: 100001,
          titleIdentityVerified: true,
        },
        {
          source: "tvdb",
          kind: "poster",
          url: "https://artworks.thetvdb.com/banners/v4/series/72454/posters/5da4995cd30fd.jpg",
          language: "ja",
          isTextless: false,
          providerScore: 100002,
          titleIdentityVerified: true,
        },
      ],
      conan,
      { ...DEFAULT_RENDER_PROFILE, useOriginalArt: true },
    );
    expect(uoaRanked.primary?.url).toContain("5da4995cd30fd.jpg");
  });

  it("recovers via parallel TVDB remoteid when TMDB /find times out and swaps to titled fallback when IMAGES is absent", async () => {
    __resetTvdbTokenCacheForTest();
    const tinyPng = createSolidRgbaPng(16, 24, () => [20, 30, 40, 255]);
    const mockFetch = async (url: URL) => {
      if (url.hostname === "api.themoviedb.org") {
        throw new DOMException("Timed out", "TimeoutError");
      }
      if (url.hostname === "api4.thetvdb.com" && url.pathname === "/v4/login") {
        return Response.json({ data: { token: "tvdb-jwt" } });
      }
      if (url.hostname === "api4.thetvdb.com" && url.pathname === "/v4/search/remoteid/tt9990001") {
        return Response.json({ data: [{ series: { id: 72454 } }] });
      }
      if (url.hostname === "api4.thetvdb.com" && url.pathname === "/v4/series/72454/extended") {
        return Response.json({
          data: {
            name: "Detective Conan",
            originalLanguage: "jpn",
            year: "1996",
            artworks: [
              {
                image: "https://artworks.thetvdb.com/banners/posters/clean-no-text.jpg",
                type: 2,
                language: null,
                includesText: false,
                width: 680,
                height: 1000,
                score: 100001,
              },
              {
                image: "https://artworks.thetvdb.com/banners/posters/conan-titled-ja.jpg",
                type: 2,
                language: "jpn",
                includesText: true,
                width: 680,
                height: 1000,
                score: 100002,
              },
              {
                image: "https://artworks.thetvdb.com/banners/logos/conan-en.png",
                type: 23,
                language: "eng",
                width: 800,
                height: 310,
                score: 5,
              },
            ],
          },
        });
      }
      if (url.hostname === "artworks.thetvdb.com") {
        return new Response(tinyPng, { status: 200, headers: { "content-type": "image/png" } });
      }
      return new Response("Not Found", { status: 404 });
    };

    const res = await handleArtworkRequest(
      new Request("https://poster.example.com/poster?id=tt9990001&type=series&shape=poster"),
      new URL("https://poster.example.com/poster?id=tt9990001&type=series&shape=poster"),
      {
        env: {},
        fetchFn: mockFetch,
        credentials: { tmdbApiKey: "t-key", tvdbApiKey: "v-key" },
      },
    );
    expect(res.status).toBe(200);
    // Without IMAGES binding to overlay conan-en.png onto clean-no-text.jpg, route must serve conan-titled-ja.jpg.
    expect(res.headers.get("x-unifiedposter-logo-action")).toBe("keep_original_artwork");
    expect(res.headers.get("x-unifiedposter-logo-reason")).toBe("no_images_binding_titled_fallback");
  });
});
