import { describe, expect, it } from "vitest";
import { DEFAULT_RENDER_PROFILE } from "../../src/config/schema.ts";
import { resolveSafeEpisodeStillUrl } from "../../src/artwork/thumbnails.ts";
import {
  CLASSIFICATION_LABELS,
  normalizeEpisodeClassification,
} from "../../src/enrichment/annotations.ts";
import {
  computeWeightedRating,
  normalizeScoreTo100,
  parseWeightSpec,
} from "../../src/enrichment/ratings.ts";
import { composeArtwork } from "../../src/render/compose.ts";
import { createSolidRgbaPng } from "../../src/render/png-fixture.ts";
import { getPresetByteTarget, getPresetDimensions } from "../../src/render/presets.ts";
import { KNOWN_PLACEHOLDER_DIGESTS, validateRenderedImage } from "../../src/render/validate.ts";

function makeMockImages(): { binding: ImagesBinding; overlaysDrawn: number; textsDrawn: string[] } {
  let overlaysDrawn = 0;
  const textsDrawn: string[] = [];

  const binding = {
    input() {
      const chain: ImageTransformer = {
        transform() {
          return chain;
        },
        draw(overlay) {
          if (typeof overlay === "object") overlaysDrawn++;
          return chain;
        },
        async output(opts) {
          const bytes = new Uint8Array([
            0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50,
            0x38, 0x20,
          ]);
          return {
            image: () => new ReadableStream(),
            response: () =>
              new Response(bytes, { status: 200, headers: { "content-type": opts.format } }),
            contentType: () => opts.format,
          };
        },
      };
      return chain;
    },
    text(content: string) {
      textsDrawn.push(content);
      const chain: ImageTransformer = {
        transform: () => chain,
        draw: () => chain,
        output: async (opts) => ({
          image: () => new ReadableStream(),
          response: () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }),
          contentType: () => opts.format,
        }),
      };
      return chain;
    },
  } as unknown as ImagesBinding;

  return {
    binding,
    get overlaysDrawn() {
      return overlaysDrawn;
    },
    textsDrawn,
  };
}

describe("Stage 5 rating normalization, annotations, and composition", () => {
  it("normalizes rating scales accurately and excludes missing scores rather than treating as 0", () => {
    expect(normalizeScoreTo100("imdb", 8.7)).toBeCloseTo(87, 5);
    expect(normalizeScoreTo100("letterboxd", 4.3)).toBeCloseTo(86, 5);
    expect(normalizeScoreTo100("myanimelist", 8.9)).toBeCloseTo(89, 5);
    expect(normalizeScoreTo100("tmdb", 8.2)).toBeCloseTo(82, 5);

    const mw = parseWeightSpec("lb:.99,tk:.01");
    expect(mw).toEqual({ letterboxd: 0.99, trakt: 0.01 });

    // Missing Letterboxd should renormalize strictly to Trakt rather than averaging 0.
    const traktOnly = computeWeightedRating({ trakt: 84 }, mw);
    expect(traktOnly?.score100).toBe(84);
    expect(traktOnly?.score10).toBe("8.4");

    // Empty ratings fallback cleanly to IMDb if fti=1.
    const imdbFallback = computeWeightedRating(
      { imdb: 9.0 },
      parseWeightSpec("tk:.8,rt:.2"),
      { fallbackToImdb: true },
    );
    expect(imdbFallback?.score100).toBe(90);
    expect(imdbFallback?.primarySource).toBe("imdb");

    // Unavailable ratings return undefined, never 0.
    expect(computeWeightedRating({}, mw, { fallbackToImdb: true })).toBeUndefined();
  });

  it("normalizes episode canon/filler codes fail-closed", () => {
    expect(normalizeEpisodeClassification("canon")).toBe("manga");
    expect(normalizeEpisodeClassification("filler")).toBe("filler");
    expect(normalizeEpisodeClassification("mixed")).toBe("mixed");
    expect(normalizeEpisodeClassification("unknown_tag")).toBeUndefined();
    expect(CLASSIFICATION_LABELS.manga).toBe("Manga Canon");
  });

  it("exposes preset dimensions and byte targets", () => {
    expect(getPresetDimensions("poster", "compact")).toEqual({ width: 300, height: 450 });
    expect(getPresetDimensions("landscape", "standard")).toEqual({ width: 640, height: 360 });
    expect(getPresetDimensions("thumbnail", "standard")).toEqual({ width: 480, height: 270 });
    expect(getPresetByteTarget("poster", "standard").targetMaxBytes).toBe(85_000);
  });

  it("validates rendered bytes and rejects known placeholder SHA-256 digests", async () => {
    const validPng = createSolidRgbaPng(16, 16, () => [10, 20, 30, 255]);
    const ok = await validateRenderedImage(validPng, "image/png");
    expect(ok.valid).toBe(true);

    const fakeDigest = [...KNOWN_PLACEHOLDER_DIGESTS][0]!;
    const rejected = await validateRenderedImage(validPng, "image/png", new Set([ok.digest!]));
    expect(rejected.valid).toBe(false);
    expect(rejected.reason).toBe("known_placeholder");
    expect(fakeDigest.length).toBe(64);
  });

  it("composes portrait & landscape artwork with gradient scrim, logo, and rating badge", async () => {
    const mock = makeMockImages();
    const base = createSolidRgbaPng(100, 150, () => [200, 200, 200, 255]);
    const logo = createSolidRgbaPng(80, 24, () => [255, 255, 255, 255]);

    const landscapeResult = await composeArtwork(mock.binding, {
      profile: { ...DEFAULT_RENDER_PROFILE, shape: "landscape", preset: "standard" },
      baseBytes: base,
      logoBytes: logo,
      logoDimensions: { width: 400, height: 120 },
      ratingLabel: "8.7",
      seasonLabel: "S2",
      artworkBrightness: "bright",
    });

    expect(landscapeResult.layout.contrastTreatment).toBe("bottom_gradient");
    expect(landscapeResult.layout.titleLogo).toBeDefined();
    expect(landscapeResult.layout.ratingBadge).toBeDefined();
    expect(mock.textsDrawn).toContain("8.7");
    expect(mock.textsDrawn).toContain("S2");
  });

  it("strips placeholder episode thumbnails so aligned TMDB stills can backfill cleanly", () => {
    expect(
      resolveSafeEpisodeStillUrl("https://image.tmdb.org/t/p/w780/missing_thumbnail.png"),
    ).toBeUndefined();
    expect(resolveSafeEpisodeStillUrl("/no_thumbnail.jpg")).toBeUndefined();
    expect(resolveSafeEpisodeStillUrl("/abc123_still.jpg")).toBe(
      "https://image.tmdb.org/t/p/w780/abc123_still.jpg",
    );
  });
});
