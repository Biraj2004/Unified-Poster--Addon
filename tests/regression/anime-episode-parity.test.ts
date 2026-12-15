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
});
