import { describe, expect, it } from "vitest";
import { normalizeEnvConfig, normalizeRenderProfile } from "../../src/config/normalize.ts";
import { handleHealthRequest } from "../../src/routes/health.ts";
import { handlePocRenderRequest } from "../../src/routes/poc.ts";
import {
  estimateTransformUnits,
  matchesRasterMagic,
  renderWithCloudflareImages,
} from "../../src/render/images.ts";
import { createSolidRgbaPng } from "../../src/render/png-fixture.ts";
import { timingSafeSecretMatch } from "../../src/security/auth.ts";

function createMockImagesBinding(options: { withText?: boolean } = {}): {
  binding: ImagesBinding;
  calls: string[];
} {
  const calls: string[] = [];
  const makeChain = (kind: string): ImageTransformer => {
    const chain: ImageTransformer = {
      transform(opts) {
        calls.push(`${kind}.transform:${JSON.stringify(opts)}`);
        return chain;
      },
      draw(overlay, opts) {
        calls.push(`${kind}.draw:${typeof overlay}:${JSON.stringify(opts)}`);
        return chain;
      },
      async output(opts) {
        calls.push(`${kind}.output:${JSON.stringify(opts)}`);
        const bytes =
          opts.format === "image/png"
            ? new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
            : new Uint8Array([
                0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56,
                0x50, 0x38, 0x20,
              ]);
        return {
          image() {
            return new ReadableStream();
          },
          response() {
            return new Response(bytes, {
              status: 200,
              headers: { "content-type": opts.format },
            });
          },
          contentType() {
            return opts.format;
          },
        };
      },
    };
    return chain;
  };

  const binding = {
    input(_stream: ReadableStream<Uint8Array>) {
      calls.push("input");
      return makeChain("img");
    },
    ...(options.withText !== false
      ? {
          text(content: string, opts?: { color?: string; size?: number }) {
            calls.push(`text:${content}:${JSON.stringify(opts ?? {})}`);
            return makeChain("text");
          },
        }
      : {}),
    async info() {
      return { format: "image/png", fileSize: 100, width: 120, height: 180 };
    },
  } as unknown as ImagesBinding;

  return { binding, calls };
}

describe("Stage 1 config, security, and PoC rendering", () => {
  it("enforces project-level budget ceilings and keeps paid services off", () => {
    const cfg = normalizeEnvConfig({
      MAX_DAILY_WORKER_REQUESTS: "999999",
      MAX_MONTHLY_IMAGE_TRANSFORMS: "5000",
      MAX_R2_STORAGE_BYTES: "9999999999",
      ALLOW_PAID_SERVICES: "true",
      ADMIN_TOKEN: "test-secret-token",
    });

    expect(cfg.budgets.maxDailyWorkerRequests).toBe(10_000);
    expect(cfg.budgets.maxMonthlyImageTransforms).toBe(3_000);
    expect(cfg.budgets.maxR2StorageBytes).toBe(3_000_000_000);
    expect(cfg.budgets.allowPaidServices).toBe(false);
    expect(cfg.adminToken).toBe("test-secret-token");
  });

  it("normalizes Posters+ baseline parameters and rejects shape=square", () => {
    const params = new URLSearchParams(
      "pc=stremio_tv_nuvio&tg=off&bgr=off&sm=hidden&_sm=sash&bp=top_left&rdm=0&uoa=1&psa=tvdb&apa=tvdb&lp=native_if_original,native,english,original,text&lmwr=0.76&lmhr=0.22&lbr=0.07&lba=1&lsh=soft&lfit=optical&ol=en",
    );
    const profile = normalizeRenderProfile(params);
    expect(profile).not.toBeNull();
    expect(profile?.logoPriority).toEqual([
      "native_if_original",
      "native",
      "english",
      "original",
    ]);
    expect(profile?.logoFit).toBe("optical");
    expect(profile?.logoShadow).toBe("soft");
    expect(profile?.portraitShowRating).toBe(false);
    expect(profile?.landscapeShowBadge).toBe(true);
    expect(profile?.animePosterSource).toBe("tvdb");
    expect(profile?.animeProviderSource).toBe("tvdb");

    expect(normalizeRenderProfile(new URLSearchParams("shape=square"))).toBeNull();
  });

  it("validates timing-safe secret comparison", async () => {
    expect(await timingSafeSecretMatch("alpha-123", "alpha-123")).toBe(true);
    expect(await timingSafeSecretMatch("alpha-123", "alpha-124")).toBe(false);
    expect(await timingSafeSecretMatch("", "alpha-123")).toBe(false);
  });

  it("generates valid RGBA PNG fixtures and detects raster magic bytes", () => {
    const png = createSolidRgbaPng(16, 16, () => [10, 20, 30, 255]);
    expect(matchesRasterMagic(png, "image/png")).toBe(true);
    expect(matchesRasterMagic(png, "image/webp")).toBe(false);
  });

  it("reports health summary without leaking secrets", async () => {
    const res = handleHealthRequest({
      env: {
        ADMIN_TOKEN: "super-secret",
        IMAGES: {},
        ARTWORK_BUCKET: {},
      },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(JSON.stringify(body)).not.toContain("super-secret");
  });

  it("requires admin auth on /poc/render and renders WebP + transparent logo", async () => {
    const { binding, calls } = createMockImagesBinding();
    const env = { ADMIN_TOKEN: "secret-abc", IMAGES: binding };

    const unauth = await handlePocRenderRequest(
      new Request("https://example.com/poc/render?shape=poster"),
      new URL("https://example.com/poc/render?shape=poster"),
      env,
    );
    expect(unauth.status).toBe(403);

    const posterRes = await handlePocRenderRequest(
      new Request("https://example.com/poc/render?shape=poster&preset=compact", {
        headers: { authorization: "Bearer secret-abc" },
      }),
      new URL("https://example.com/poc/render?shape=poster&preset=compact"),
      env,
    );
    expect(posterRes.status).toBe(200);
    expect(posterRes.headers.get("content-type")).toBe("image/webp");
    expect(posterRes.headers.get("x-unifiedposter-transforms")).toBe("4");
    expect(posterRes.headers.get("x-unifiedposter-text-rendered")).toBe("true");
    expect(calls.some((c) => c.startsWith("text:8.7:"))).toBe(true);

    const logoRes = await handlePocRenderRequest(
      new Request("https://example.com/poc/render?shape=logo&fmt=png", {
        headers: { "x-admin-token": "secret-abc" },
      }),
      new URL("https://example.com/poc/render?shape=logo&fmt=png"),
      env,
    );
    expect(logoRes.status).toBe(200);
    expect(logoRes.headers.get("content-type")).toBe("image/png");
    expect(logoRes.headers.get("x-unifiedposter-transforms")).toBe("1");
  });

  it("estimates transformation units conservatively and degrades safely if text() missing", async () => {
    const { binding } = createMockImagesBinding({ withText: false });
    const req = {
      baseBytes: createSolidRgbaPng(8, 8, () => [0, 0, 0, 255]),
      width: 300,
      height: 450,
      format: "image/webp" as const,
      quality: 80,
      overlays: [{ bytes: createSolidRgbaPng(4, 4, () => [255, 255, 255, 255]) }],
      texts: [{ text: "8.7" }],
    };
    expect(estimateTransformUnits(req)).toBe(3);
    const out = await renderWithCloudflareImages(binding, req);
    expect(out.textRendered).toBe(false);
    expect(matchesRasterMagic(out.bytes, out.contentType)).toBe(true);
  });
});
