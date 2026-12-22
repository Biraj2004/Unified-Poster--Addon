import { describe, expect, it } from "vitest";
import { buildEpisodeThumbnailPlan, resolveSafeEpisodeStillUrl } from "../../src/artwork/thumbnails.ts";
import { createSolidRgbaPng } from "../../src/render/png-fixture.ts";
import { isolateResourceTracker } from "../../src/resources/accounting.ts";
import { handleArtworkRequest } from "../../src/routes/artwork.ts";
import { handleThumbnailRequest } from "../../src/routes/thumbnail.ts";

describe("Stage 7 anime parity, episode thumbnails, and on-demand rendering", () => {
  it("sanitizes episode still paths and preserves exact episode coordinates", () => {
    expect(resolveSafeEpisodeStillUrl("/abc123.jpg")).toBe(
      "https://image.tmdb.org/t/p/w780/abc123.jpg",
    );
    expect(resolveSafeEpisodeStillUrl("https://artworks.thetvdb.com/banners/ep1.jpg")).toBe(
      "https://artworks.thetvdb.com/banners/ep1.jpg",
    );
    expect(resolveSafeEpisodeStillUrl("/../secret.jpg")).toBeUndefined();
    expect(resolveSafeEpisodeStillUrl("https://evil.example.com/ep.jpg")).toBeUndefined();
    expect(
      resolveSafeEpisodeStillUrl("https://artworks.thetvdb.com/banners/images/missing/episode.jpg"),
    ).toBeUndefined();
    expect(
      resolveSafeEpisodeStillUrl("https://media.kitsu.app/episodes/thumbnails/original/missing.png"),
    ).toBeUndefined();

    const plan = buildEpisodeThumbnailPlan({
      coordinates: {
        nativeEpisodeId: "kitsu:244:64",
        playbackEpisodeId: "kitsu:244:64",
        seasonNumber: 4,
        episodeNumber: 64,
        absoluteEpisodeNumber: 64,
      },
      rawStill: "/bleach64.jpg",
      verifiedFillerCode: "filler",
      episodeRating: 7.4,
    });

    expect(plan?.coordinates.nativeEpisodeId).toBe("kitsu:244:64");
    expect(plan?.coordinates.absoluteEpisodeNumber).toBe(64);
    expect(plan?.classification).toBe("filler");
    expect(plan?.classificationLabel).toBe("Filler");
    expect(plan?.episodeRatingLabel).toBe("7.4");

    // Unverified filler codes must never produce guessed banners.
    const ambiguousPlan = buildEpisodeThumbnailPlan({
      coordinates: { episodeNumber: 1 },
      rawStill: "/ep1.jpg",
      verifiedFillerCode: "maybe_filler",
    });
    expect(ambiguousPlan?.classification).toBeUndefined();
  });

  it("serves on-demand episode thumbnails with filler badge and R2 persistence", async () => {
    isolateResourceTracker.reset();
    const stillBytes = createSolidRgbaPng(64, 36, () => [40, 80, 120, 255]);
    const bucketMap = new Map<string, Uint8Array>();

    const mockBucket = {
      async get(k: string) {
        const val = bucketMap.get(k);
        if (!val) return null;
        return {
          httpEtag: '"e"',
          uploaded: new Date(),
          httpMetadata: { contentType: "image/webp" },
          customMetadata: { contentType: "image/webp" },
          arrayBuffer: async () => val.slice().buffer,
        };
      },
      async put(k: string, val: Uint8Array) {
        bucketMap.set(k, val);
        return {};
      },
    } as unknown as R2Bucket;

    const mockImages = {
      input() {
        const chain: ImageTransformer = {
          transform: () => chain,
          draw: () => chain,
          output: async (opts) => ({
            image: () => new ReadableStream(),
            response: () =>
              new Response(
                new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
                { status: 200, headers: { "content-type": opts.format } },
              ),
            contentType: () => opts.format,
          }),
        };
        return chain;
      },
      text() {
        const chain: ImageTransformer = {
          transform: () => chain,
          draw: () => chain,
          output: async () => ({
            image: () => new ReadableStream(),
            response: () => new Response(new Uint8Array([1]), { status: 200 }),
            contentType: () => "image/png",
          }),
        };
        return chain;
      },
    } as unknown as ImagesBinding;

    const url = new URL(
      "https://poster.example.com/thumbnail?id=kitsu:244:64&type=series&still=/ep64.jpg&fill=filler&ep_rating=7.4",
    );
    const res1 = await handleThumbnailRequest(new Request(url), url, {
      env: { IMAGES: mockImages, ARTWORK_BUCKET: mockBucket },
      fetchFn: async () =>
        new Response(stillBytes, { status: 200, headers: { "content-type": "image/png" } }),
    });
    expect(res1.status).toBe(200);
    expect(res1.headers.get("x-unifiedposter-cache")).toBe("MISS");
    expect(res1.headers.get("x-unifiedposter-filler")).toBe("filler");

    // Second request hits R2 without calling fetchFn or Images!
    const res2 = await handleThumbnailRequest(new Request(url), url, {
      env: { IMAGES: mockImages, ARTWORK_BUCKET: mockBucket },
      fetchFn: async () => {
        throw new Error("Should not hit upstream on R2 cache hit");
      },
    });
    expect(res2.status).toBe(200);
    expect(res2.headers.get("x-unifiedposter-cache")).toBe("R2_HIT");
  });

  it("handles end-to-end /poster requests with LKG fallback on upstream outages", async () => {
    isolateResourceTracker.reset();
    const posterBytes = createSolidRgbaPng(40, 60, () => [80, 40, 20, 255]);
    const bucketMap = new Map<string, Uint8Array>();

    const mockImages = {
      input() {
        const chain: ImageTransformer = {
          transform: () => chain,
          draw: () => chain,
          output: async (opts) => ({
            image: () => new ReadableStream(),
            response: () =>
              new Response(
                new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
                { status: 200, headers: { "content-type": opts.format } },
              ),
            contentType: () => opts.format,
          }),
        };
        return chain;
      },
    } as unknown as ImagesBinding;

    const mockBucket = {
      async get(k: string) {
        const val = bucketMap.get(k);
        if (!val) return null;
        return {
          httpEtag: '"e"',
          uploaded: new Date(),
          httpMetadata: { contentType: "image/webp" },
          customMetadata: { contentType: "image/webp", createdAtMs: String(Date.now()) },
          arrayBuffer: async () => val.slice().buffer,
        };
      },
      async put(k: string, val: Uint8Array) {
        bucketMap.set(k, val);
        return {};
      },
    } as unknown as R2Bucket;

    const url = new URL(
      "https://poster.example.com/poster?id=tt1375666&type=movie&shape=poster&fb=https://image.tmdb.org/t/p/w500/inc.png",
    );
    const res = await handleArtworkRequest(new Request(url), url, {
      env: { IMAGES: mockImages, ARTWORK_BUCKET: mockBucket },
      credentials: {},
      fetchFn: async () =>
        new Response(posterBytes, { status: 200, headers: { "content-type": "image/png" } }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-unifiedposter-cache")).toBe("MISS");
    expect(bucketMap.size).toBe(2); // primary + LKG
  });

  it("resolves episode stills from TVDB absolute order and Kitsu when TMDB lacks stills for long-running anime", async () => {
    const stillPng = createSolidRgbaPng(64, 36, () => [20, 90, 140, 255]);
    const requestedUrls: string[] = [];

    const mockFetch = async (url: URL) => {
      requestedUrls.push(url.href);
      if (url.hostname === "kitsu.app" && url.pathname === "/api/edge/anime/876") {
        return Response.json({
          data: {
            id: "876",
            attributes: {
              canonicalTitle: "Crayon Shin-chan",
              subtype: "TV",
              startDate: "1992-04-13",
              posterImage: { large: "https://media.kitsu.app/anime/poster_images/876/large.jpg" },
            },
          },
          included: [
            { type: "mappings", attributes: { externalSite: "thetvdb/series", externalId: "79654" } },
          ],
        });
      }
      if (url.hostname === "kitsu.app" && url.pathname === "/api/edge/anime/876/episodes") {
        return Response.json({ data: [] });
      }
      if (url.hostname === "api4.thetvdb.com" && url.pathname === "/v4/login") {
        return Response.json({ data: { token: "tvdb-jwt-shin" } });
      }
      if (url.hostname === "api4.thetvdb.com" && url.pathname === "/v4/series/79654/extended") {
        return Response.json({
          data: {
            name: "Shin Chan",
            originalLanguage: "jpn",
            year: "1992",
            artworks: [],
          },
        });
      }
      if (url.hostname === "api4.thetvdb.com" && url.pathname === "/v4/series/79654/episodes/absolute") {
        return Response.json({
          data: {
            episodes: [
              {
                id: 150,
                number: 150,
                absoluteNumber: 150,
                seasonNumber: 1995,
                image: "/banners/episodes/79654/150.jpg",
              },
            ],
          },
        });
      }
      if (url.hostname === "artworks.thetvdb.com") {
        return new Response(stillPng, { status: 200, headers: { "content-type": "image/png" } });
      }
      return new Response("Not found", { status: 404 });
    };

    const url = new URL("https://poster.example.com/thumbnail?id=kitsu:876:150&type=series");
    const res = await handleThumbnailRequest(new Request(url), url, {
      env: {},
      fetchFn: mockFetch,
      credentials: { tvdbApiKey: "tvdb-test-key" },
    });

    expect(res.status).toBe(200);
    expect(requestedUrls.some((u) => u.includes("/v4/series/79654/episodes/absolute"))).toBe(true);
    expect(requestedUrls.some((u) => u === "https://artworks.thetvdb.com/banners/episodes/79654/150.jpg")).toBe(
      true,
    );
  });

  it("maps omitted-season anime episodes onto multi-season TMDB episodes via bridge and uses Kitsu episode stills when available", async () => {
    const stillPng = createSolidRgbaPng(64, 36, () => [80, 60, 110, 255]);
    const requestedUrls: string[] = [];
    let kitsuHasStill = false;

    const mockFetch = async (url: URL) => {
      requestedUrls.push(url.href);
      if (url.hostname === "kitsu.app" && url.pathname === "/api/edge/anime/99901") {
        return Response.json({
          data: {
            id: "99901",
            attributes: {
              canonicalTitle: "Long Running Anime",
              subtype: "TV",
              startDate: "1998-01-01",
            },
          },
        });
      }
      if (url.hostname === "kitsu.app" && url.pathname === "/api/edge/anime/99901/episodes") {
        return Response.json({
          data: kitsuHasStill
            ? [
                {
                  id: "ep120",
                  attributes: {
                    number: 120,
                    thumbnail: { original: "https://media.kitsu.io/episodes/thumbnails/120.jpg" },
                  },
                },
              ]
            : [],
        });
      }
      if (url.hostname === "api.themoviedb.org" && url.pathname === "/3/search/tv") {
        return Response.json({
          results: [
            {
              id: 88801,
              name: "Long Running Anime",
              original_language: "ja",
              first_air_date: "1998-01-01",
              genre_ids: [16],
            },
          ],
        });
      }
      if (url.hostname === "api.themoviedb.org" && url.pathname === "/3/tv/88801") {
        return Response.json({
          id: 88801,
          name: "Long Running Anime",
          original_language: "ja",
          first_air_date: "1998-01-01",
          genres: [{ id: 16 }],
          seasons: [
            { season_number: 1, episode_count: 50 },
            { season_number: 2, episode_count: 50 },
            { season_number: 3, episode_count: 50 },
          ],
          images: {
            backdrops: [{ file_path: "/series-bg.jpg", iso_639_1: null, vote_count: 20, vote_average: 8.0 }],
          },
        });
      }
      if (url.hostname === "api.themoviedb.org" && url.pathname === "/3/tv/88801/season/3/episode/20/images") {
        return Response.json({ stills: [{ file_path: "/tmdb-s3e20.jpg", width: 1280, height: 720 }] });
      }
      if (url.hostname === "image.tmdb.org" && url.pathname.endsWith("/tmdb-s3e20.jpg")) {
        return new Response(stillPng, { status: 200, headers: { "content-type": "image/png" } });
      }
      if (url.hostname === "media.kitsu.io") {
        return new Response(stillPng, { status: 200, headers: { "content-type": "image/png" } });
      }
      return new Response("Not found", { status: 404 });
    };

    const url = new URL("https://poster.example.com/thumbnail?id=kitsu:99901:120&type=series");
    const tmdbRes = await handleThumbnailRequest(new Request(url), url, {
      env: {},
      fetchFn: mockFetch,
      credentials: { tmdbApiKey: "tmdb-test-key" },
    });
    expect(tmdbRes.status).toBe(200);
    expect(requestedUrls.some((u) => u.includes("/3/tv/88801/season/3/episode/20/images"))).toBe(true);
    expect(requestedUrls.some((u) => u.endsWith("/tmdb-s3e20.jpg"))).toBe(true);

    // When Kitsu already provides an episode still, skip the 3-step TMDB search bridge.
    requestedUrls.length = 0;
    kitsuHasStill = true;
    const kitsuRes = await handleThumbnailRequest(new Request(url), url, {
      env: {},
      fetchFn: mockFetch,
      credentials: { tmdbApiKey: "tmdb-test-key" },
    });
    expect(kitsuRes.status).toBe(200);
    expect(requestedUrls.some((u) => u === "https://media.kitsu.io/episodes/thumbnails/120.jpg")).toBe(true);
    expect(requestedUrls.some((u) => u.includes("/3/search/tv"))).toBe(false);
  });

  it("supports opt-in backdrop_fallback=1 and placeholder=1 on /thumbnail while preserving default 404", async () => {
    const bgPng = createSolidRgbaPng(64, 36, () => [15, 35, 65, 255]);
    const mockFetch = async (url: URL) => {
      if (url.hostname === "api.themoviedb.org" && url.pathname === "/3/tv/77701") {
        return Response.json({
          id: 77701,
          name: "Old Anime",
          original_language: "ja",
          first_air_date: "1992-04-13",
          genres: [{ id: 16 }],
          images: {
            backdrops: [{ file_path: "/old-anime-bg.jpg", iso_639_1: null, vote_count: 10, vote_average: 7.5 }],
          },
        });
      }
      if (url.hostname === "api.themoviedb.org" && url.pathname.includes("/images")) {
        return Response.json({ stills: [] });
      }
      if (url.hostname === "image.tmdb.org") {
        return new Response(bgPng, { status: 200, headers: { "content-type": "image/png" } });
      }
      return new Response("Not found", { status: 404 });
    };

    const defaultRes = await handleThumbnailRequest(
      new Request("https://poster.example.com/thumbnail?id=tmdb:77701&type=series&season=1&episode=500"),
      new URL("https://poster.example.com/thumbnail?id=tmdb:77701&type=series&season=1&episode=500"),
      { env: {}, fetchFn: mockFetch, credentials: { tmdbApiKey: "t-key" } },
    );
    expect(defaultRes.status).toBe(404);

    const bgRes = await handleThumbnailRequest(
      new Request(
        "https://poster.example.com/thumbnail?id=tmdb:77701&type=series&season=1&episode=500&backdrop_fallback=1",
      ),
      new URL(
        "https://poster.example.com/thumbnail?id=tmdb:77701&type=series&season=1&episode=500&backdrop_fallback=1",
      ),
      { env: {}, fetchFn: mockFetch, credentials: { tmdbApiKey: "t-key" } },
    );
    expect(bgRes.status).toBe(200);

    const placeholderRes = await handleThumbnailRequest(
      new Request(
        "https://poster.example.com/thumbnail?id=tmdb:77701&type=series&season=1&episode=500&placeholder=1",
      ),
      new URL(
        "https://poster.example.com/thumbnail?id=tmdb:77701&type=series&season=1&episode=500&placeholder=1",
      ),
      { env: {}, fetchFn: async () => new Response("nope", { status: 404 }), credentials: {} },
    );
    expect(placeholderRes.status).toBe(200);
    expect(placeholderRes.headers.get("content-type")).toBe("image/png");
    expect(placeholderRes.headers.get("x-unifiedposter-cache")).toBe("PLACEHOLDER");
  });

  it("blocks Season 1 still fallback on sequel anime, maps explicit tmdb_id multi-season episodes, and skips episode calls on /poster", async () => {
    const stillPng = createSolidRgbaPng(64, 36, () => [35, 95, 75, 255]);
    const posterPng = createSolidRgbaPng(40, 60, () => [35, 95, 75, 255]);
    const seenUrls: string[] = [];

    const mockFetch = async (url: URL) => {
      seenUrls.push(url.href);
      if (url.hostname === "kitsu.app" && url.pathname === "/api/edge/anime/99902") {
        return Response.json({
          data: {
            id: "99902",
            attributes: { canonicalTitle: "Sequel Anime", subtype: "TV", startDate: "2022-10-01" },
          },
          included: [{ type: "mappings", attributes: { externalSite: "anilist/anime", externalId: "55002" } }],
        });
      }
      if (url.hostname === "kitsu.app" && url.pathname === "/api/edge/anime/99903") {
        return Response.json({
          data: {
            id: "99903",
            attributes: { canonicalTitle: "Multi Season Anime", subtype: "TV", startDate: "1998-01-01" },
          },
          included: [{ type: "mappings", attributes: { externalSite: "anilist/anime", externalId: "55003" } }],
        });
      }
      if (url.hostname === "kitsu.app" && url.pathname.endsWith("/episodes")) {
        return Response.json({ data: [] });
      }
      if (url.hostname === "graphql.anilist.co") {
        return Response.json({
          data: {
            Media: {
              id: 55002,
              format: "TV",
              title: { romaji: "Sequel Anime" },
              startDate: { year: 2022, month: 10, day: 1 },
              relations: {
                edges: [{ relationType: "PREQUEL", node: { id: 1, type: "ANIME", format: "TV" } }],
              },
            },
          },
        });
      }
      if (url.hostname === "api.themoviedb.org" && url.pathname === "/3/tv/88802") {
        return Response.json({
          id: 88802,
          name: "Sequel Anime",
          original_language: "ja",
          first_air_date: "2020-01-01",
          genres: [{ id: 16 }],
        });
      }
      if (url.hostname === "api.themoviedb.org" && url.pathname === "/3/tv/88803") {
        return Response.json({
          id: 88803,
          name: "Multi Season Anime",
          original_language: "ja",
          first_air_date: "1998-01-01",
          genres: [{ id: 16 }],
          seasons: [
            { season_number: 1, episode_count: 50 },
            { season_number: 2, episode_count: 50 },
            { season_number: 3, episode_count: 50 },
          ],
          images: {
            posters: [{ file_path: "/multi-poster.jpg", iso_639_1: "en", vote_count: 5, vote_average: 7.0 }],
          },
        });
      }
      if (url.hostname === "api.themoviedb.org" && url.pathname === "/3/tv/88803/season/3/episode/20/images") {
        return Response.json({ stills: [{ file_path: "/s3e20.jpg", width: 1280, height: 720 }] });
      }
      if (url.hostname === "image.tmdb.org" && url.pathname.endsWith("/s3e20.jpg")) {
        return new Response(stillPng, { status: 200, headers: { "content-type": "image/png" } });
      }
      if (url.hostname === "image.tmdb.org" && url.pathname.endsWith("/multi-poster.jpg")) {
        return new Response(posterPng, { status: 200, headers: { "content-type": "image/png" } });
      }
      return new Response("Not found", { status: 404 });
    };

    // 1. Sequel anime (hasPrequel=true) with omitted season must NOT leak Season 1 episode stills.
    const sequelRes = await handleThumbnailRequest(
      new Request("https://poster.example.com/thumbnail?id=kitsu:99902:5&tmdb_id=88802&type=series"),
      new URL("https://poster.example.com/thumbnail?id=kitsu:99902:5&tmdb_id=88802&type=series"),
      { env: {}, fetchFn: mockFetch, credentials: { tmdbApiKey: "t-key" } },
    );
    expect(sequelRes.status).toBe(404);
    expect(seenUrls.some((u) => u.includes("/3/tv/88802/season/1/episode/5/images"))).toBe(false);

    // 2. Explicit tmdb_id + omitted season on non-sequel maps abs ep 120 -> Season 3 Episode 20.
    seenUrls.length = 0;
    const multiRes = await handleThumbnailRequest(
      new Request("https://poster.example.com/thumbnail?id=kitsu:99903:120&tmdb_id=88803&type=series"),
      new URL("https://poster.example.com/thumbnail?id=kitsu:99903:120&tmdb_id=88803&type=series"),
      {
        env: {},
        fetchFn: async (url) => {
          if (url.hostname === "graphql.anilist.co") {
            return Response.json({
              data: {
                Media: {
                  id: 55003,
                  format: "TV",
                  title: { romaji: "Multi Season Anime" },
                  startDate: { year: 1998, month: 1, day: 1 },
                  relations: { edges: [] },
                },
              },
            });
          }
          return mockFetch(url);
        },
        credentials: { tmdbApiKey: "t-key" },
      },
    );
    expect(multiRes.status).toBe(200);
    expect(seenUrls.some((u) => u.includes("/3/tv/88803/season/3/episode/20/images"))).toBe(true);

    // 3. /poster requests with an episode coordinate must NOT trigger episode still queries.
    seenUrls.length = 0;
    const posterRes = await handleArtworkRequest(
      new Request("https://poster.example.com/poster?id=kitsu:99903:120&tmdb_id=88803&type=series&shape=poster"),
      new URL("https://poster.example.com/poster?id=kitsu:99903:120&tmdb_id=88803&type=series&shape=poster"),
      { env: {}, fetchFn: mockFetch, credentials: { tmdbApiKey: "t-key" } },
    );
    expect(posterRes.status).toBe(200);
    expect(seenUrls.some((u) => u.includes("/episodes"))).toBe(false);
    expect(seenUrls.some((u) => u.includes("/episode/"))).toBe(false);
  });
});
