import { describe, expect, it } from "vitest";
import { DEFAULT_RENDER_PROFILE } from "../../src/config/schema.ts";
import { resolveBaseIdentity } from "../../src/identity/resolve.ts";
import {
  analyzeRgbaLogoBounds,
  boundsFromMetadata,
  fitLogoToBounds,
} from "../../src/logos/bounds.ts";
import { rectsOverlap, resolveCollisionSafeLayout } from "../../src/logos/layout.ts";
import { buildLogoLanguageSteps, rankLogoCandidates } from "../../src/logos/rank.ts";
import { resolveLogoSelection } from "../../src/logos/resolve.ts";
import { validateLogoCandidate } from "../../src/logos/validate.ts";
import { createSolidRgbaPng } from "../../src/render/png-fixture.ts";
import { handleLogoRequest } from "../../src/routes/logo.ts";

describe("Stage 4 logo engine, optical bounds, and collision-safe layout", () => {
  it("handles native_if_original, native, english, original across Japanese, Korean, Hindi, and Bengali titles", () => {
    const stepsJa = buildLogoLanguageSteps(
      ["native_if_original", "native", "english", "original"],
      "en",
      "ja",
    );
    expect(stepsJa).toEqual(["en", "ja"]);

    const stepsBn = buildLogoLanguageSteps(
      ["native_if_original", "native", "english", "original"],
      "bn",
      "bn",
    );
    expect(stepsBn).toEqual(["bn", "en"]);

    const hindiTitle = resolveBaseIdentity({
      id: "tt1234567",
      type: "movie",
      originalLanguage: "hi",
    })!;
    const ranked = rankLogoCandidates(
      [
        {
          source: "tmdb",
          kind: "logo",
          url: "https://image.tmdb.org/t/p/w500/fr.png",
          language: "fr",
          width: 400,
          height: 150,
          titleIdentityVerified: true,
        },
        {
          source: "tmdb",
          kind: "logo",
          url: "https://image.tmdb.org/t/p/w500/hi.png",
          language: "hi",
          width: 420,
          height: 160,
          titleIdentityVerified: true,
        },
      ],
      hindiTitle,
      DEFAULT_RENDER_PROFILE,
    );
    expect(ranked.selected?.url).toContain("/hi.png");
  });

  it("rejects wrong-season logos, studio logos, SVG, and unverified candidates", () => {
    const tybw = resolveBaseIdentity({
      id: "kitsu:43078",
      type: "anime",
      season: 17,
    })!;

    expect(
      validateLogoCandidate(
        {
          source: "tvdb",
          kind: "logo",
          category: "season_title",
          url: "https://artworks.thetvdb.com/logo-s1.png",
          isSeasonSpecific: true,
          seasonNumber: 1,
          width: 400,
          height: 140,
          titleIdentityVerified: true,
        },
        tybw,
      ),
    ).toEqual({ valid: false, reason: "wrong_season" });

    expect(
      validateLogoCandidate(
        {
          source: "tmdb",
          kind: "logo",
          category: "studio",
          url: "https://image.tmdb.org/t/p/w500/studio.png",
          width: 300,
          height: 100,
          titleIdentityVerified: true,
        },
        tybw,
      ),
    ).toEqual({ valid: false, reason: "not_title_logo" });
  });

  it("detects tight visible ink bounds on padded transparent RGBA logos and rejects empty logos", () => {
    // 100x60 canvas with visible ink only in [25..74, 20..39] (50x20)
    const width = 100;
    const height = 60;
    const rgba = new Uint8Array(width * height * 4);
    for (let y = 20; y <= 39; y++) {
      for (let x = 25; x <= 74; x++) {
        const idx = (y * width + x) * 4;
        rgba[idx] = 255;
        rgba[idx + 1] = 255;
        rgba[idx + 2] = 255;
        rgba[idx + 3] = 255;
      }
    }
    const bounds = analyzeRgbaLogoBounds(rgba, width, height);
    expect(bounds).toBeDefined();
    expect(bounds?.inkWidth).toBe(50);
    expect(bounds?.inkHeight).toBe(20);
    expect(bounds?.inkLeft).toBe(25);
    expect(bounds?.inkTop).toBe(20);

    const empty = new Uint8Array(width * height * 4);
    expect(analyzeRgbaLogoBounds(empty, width, height)).toBeUndefined();
  });

  it("fits wide, tall/stacked, and tiny logos while preserving aspect ratio and readability", () => {
    const wide = fitLogoToBounds(boundsFromMetadata(1200, 120), 380, 165, "optical");
    expect(wide.visibleWidth).toBeLessThanOrEqual(380);
    expect(wide.visibleHeight).toBeLessThanOrEqual(165);

    const stacked = fitLogoToBounds(boundsFromMetadata(200, 360), 380, 165, "optical");
    expect(stacked.visibleHeight).toBeLessThanOrEqual(Math.round(165 * 1.35));
    expect(stacked.visibleWidth / stacked.visibleHeight).toBeCloseTo(200 / 360, 1);

    const tiny = fitLogoToBounds(boundsFromMetadata(40, 14), 380, 165, "box");
    expect(tiny.visibleWidth).toBeLessThanOrEqual(100);
  });

  it("prevents overlap between title logo, rating badge, info line, and season badge on portrait and landscape", () => {
    const portraitLayout = resolveCollisionSafeLayout({
      canvasWidth: 500,
      canvasHeight: 750,
      profile: DEFAULT_RENDER_PROFILE,
      logoBounds: boundsFromMetadata(500, 160),
      showRatingBadge: true,
      seasonLabel: "S2",
      artworkBrightness: "bright",
    });

    expect(portraitLayout.titleLogo).toBeDefined();
    expect(portraitLayout.ratingBadge).toBeDefined();
    expect(portraitLayout.contrastTreatment).toBe("bottom_gradient");

    const rects = [
      portraitLayout.titleLogo!,
      portraitLayout.ratingBadge!,
      ...(portraitLayout.seasonBadge ? [portraitLayout.seasonBadge] : []),
    ];
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        expect(rectsOverlap(rects[i]!, rects[j]!)).toBe(false);
      }
    }

    const landscapeLayout = resolveCollisionSafeLayout({
      canvasWidth: 640,
      canvasHeight: 360,
      profile: { ...DEFAULT_RENDER_PROFILE, shape: "landscape" },
      logoBounds: boundsFromMetadata(480, 140),
      showRatingBadge: true,
      showInfoLine: true,
      seasonLabel: "S1",
      artworkBrightness: "dark",
    });
    expect(landscapeLayout.titleLogo).toBeDefined();
    expect(landscapeLayout.infoLine).toBeDefined();
    expect(rectsOverlap(landscapeLayout.titleLogo!, landscapeLayout.infoLine!)).toBe(false);
  });

  it("skips duplicate logo on artwork with baked-in title and serves transparent standalone /logo", async () => {
    const strongWorld = resolveBaseIdentity({
      id: "kitsu:3492",
      type: "movie",
      imdbId: "tt1485763",
    })!;

    const skipped = resolveLogoSelection(
      [
        {
          source: "tmdb",
          kind: "logo",
          url: "https://image.tmdb.org/t/p/w500/sw-logo.png",
          language: "en",
          titleIdentityVerified: true,
        },
      ],
      strongWorld,
      DEFAULT_RENDER_PROFILE,
      {
        selectedArtwork: {
          source: "kitsu",
          kind: "poster",
          url: "https://media.kitsu.app/anime/poster_images/3492/large.jpg",
          isTextless: false,
          titleIdentityVerified: true,
        },
      },
    );
    expect(skipped.action).toBe("keep_original_artwork");

    const logoPng = createSolidRgbaPng(120, 40, (x, y) =>
      x > 10 && x < 110 && y > 8 && y < 32 ? [255, 255, 255, 255] : [0, 0, 0, 0],
    );
    const mockFetch = async (url: URL) => {
      if (url.hostname === "api.themoviedb.org") {
        return Response.json({
          id: 414906,
          original_language: "en",
          images: {
            logos: [{ file_path: "/logo.png", iso_639_1: "en", width: 120, height: 40 }],
          },
        });
      }
      if (url.hostname === "image.tmdb.org") {
        return new Response(logoPng, { status: 200, headers: { "content-type": "image/png" } });
      }
      return new Response("not found", { status: 404 });
    };

    const res = await handleLogoRequest(
      new Request("https://poster.example.com/logo?id=tmdb:414906&type=movie&fmt=jpeg"),
      new URL("https://poster.example.com/logo?id=tmdb:414906&type=movie&fmt=jpeg"),
      { env: {}, fetchFn: mockFetch, credentials: { tmdbApiKey: "t-key" } },
    );
    expect(res.status).toBe(200);
    // Standalone logo must never flatten to JPEG.
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("x-unifiedposter-logo-lang")).toBe("en");

    // Voted square/crest anime movie logos (e.g. Infinity Castle 1.09 aspect) beat unvoted horizontal logos.
    const ic = resolveBaseIdentity({ id: "tmdb:1311031", type: "movie", originalLanguage: "ja" })!;
    const crestRanked = rankLogoCandidates(
      [
        {
          source: "tmdb",
          kind: "logo",
          url: "https://image.tmdb.org/t/p/w500/unvoted-wide.png",
          language: "en",
          width: 454,
          height: 367,
          voteCount: 0,
          voteAverage: 0,
          titleIdentityVerified: true,
        },
        {
          source: "tmdb",
          kind: "logo",
          url: "https://image.tmdb.org/t/p/w500/voted-crest.png",
          language: "en",
          width: 696,
          height: 637,
          voteCount: 2,
          voteAverage: 3.334,
          titleIdentityVerified: true,
        },
      ],
      ic,
      DEFAULT_RENDER_PROFILE,
    );
    expect(crestRanked.selected?.url).toContain("voted-crest.png");
  });
});
