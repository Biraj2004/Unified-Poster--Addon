import { describe, expect, it } from "vitest";
import { selectSafeFallback } from "../../src/artwork/fallback.ts";
import { rankArtworkCandidates } from "../../src/artwork/rank.ts";
import { resolveArtworkForIdentity } from "../../src/artwork/resolve.ts";
import { DEFAULT_RENDER_PROFILE } from "../../src/config/schema.ts";
import { resolveBaseIdentity } from "../../src/identity/resolve.ts";
import { __resetAniListCooldownForTest } from "../../src/providers/anilist.ts";
import { __resetTvdbTokenCacheForTest } from "../../src/providers/tvdb.ts";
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
});
