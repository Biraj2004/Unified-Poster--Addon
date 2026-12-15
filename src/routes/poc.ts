import { PORTRAIT_PRESETS, LANDSCAPE_PRESETS } from "../config/defaults.ts";
import { normalizeEnvConfig, normalizeRenderProfile } from "../config/normalize.ts";
import { getImageInfo, matchesRasterMagic, renderWithCloudflareImages } from "../render/images.ts";
import { createSolidRgbaPng } from "../render/png-fixture.ts";
import { isolateResourceTracker } from "../resources/accounting.ts";
import { evaluateRenderAdmission } from "../resources/admission.ts";
import { extractBearerOrHeaderToken, timingSafeSecretMatch } from "../security/auth.ts";

export async function handlePocRenderRequest(
  request: Request,
  url: URL,
  env: Record<string, unknown>,
): Promise<Response> {
  if (request.method !== "GET") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { allow: "GET", "cache-control": "private, no-store" },
    });
  }

  const runtime = normalizeEnvConfig(env);
  isolateResourceTracker.recordRequest();
  const providedToken = extractBearerOrHeaderToken(request);
  if (!(await timingSafeSecretMatch(providedToken, runtime.adminToken))) {
    return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
      status: 403,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "private, no-store",
      },
    });
  }

  const admission = evaluateRenderAdmission(isolateResourceTracker.snapshot(), runtime.budgets, "preview", 2);
  if (!admission.admitted) {
    return new Response(JSON.stringify({ ok: false, error: admission.reason }), {
      status: 503,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "private, no-store",
      },
    });
  }

  const profile = normalizeRenderProfile(url.searchParams);
  if (!profile) {
    return new Response(JSON.stringify({ ok: false, error: "unsupported_shape" }), {
      status: 400,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "private, no-store",
      },
    });
  }

  const images = env.IMAGES as ImagesBinding | undefined;
  if (!images || typeof images.input !== "function") {
    return new Response(JSON.stringify({ ok: false, error: "images_binding_unavailable" }), {
      status: 503,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "private, no-store",
      },
    });
  }

  const startedAt = performance.now();

  if (profile.shape === "logo") {
    // Verify alpha channel preservation for standalone transparent logo output.
    const transparentLogo = createSolidRgbaPng(160, 64, (x, y) => {
      const insideLetterBar = x >= 24 && x < 136 && y >= 18 && y < 46;
      return insideLetterBar ? [245, 248, 250, 255] : [0, 0, 0, 0];
    });
    const rendered = await renderWithCloudflareImages(images, {
      baseBytes: transparentLogo,
      width: 160,
      height: 64,
      fit: "contain",
      format: profile.format === "image/jpeg" ? "image/webp" : profile.format,
      quality: profile.quality,
    });
    isolateResourceTracker.recordTransforms(rendered.estimatedTransforms);
    if (!matchesRasterMagic(rendered.bytes, rendered.contentType)) {
      return new Response(JSON.stringify({ ok: false, error: "invalid_rendered_image" }), {
        status: 502,
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
      });
    }
    const outInfo = await getImageInfo(images, rendered.bytes);
    const elapsedMs = Math.round(performance.now() - startedAt);
    return new Response(rendered.bytes, {
      status: 200,
      headers: {
        "content-type": rendered.contentType,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "x-unifiedposter-transforms": String(rendered.estimatedTransforms),
        "x-unifiedposter-render-ms": String(elapsedMs),
        "x-unifiedposter-text-rendered": String(rendered.textRendered),
        "x-unifiedposter-dimensions": outInfo?.width && outInfo?.height ? `${outInfo.width}x${outInfo.height}` : "unknown",
      },
    });
  }

  const dims =
    profile.shape === "landscape"
      ? LANDSCAPE_PRESETS[profile.preset]
      : PORTRAIT_PRESETS[profile.preset];

  const basePng = createSolidRgbaPng(120, profile.shape === "landscape" ? 68 : 180, (x, y) => [
    Math.min(255, 28 + Math.round((x / 120) * 40)),
    Math.min(255, 48 + Math.round((y / 180) * 60)),
    88,
    255,
  ]);
  const logoOverlay = createSolidRgbaPng(96, 28, (x, y) =>
    x >= 8 && x < 88 && y >= 6 && y < 22 ? [255, 255, 255, 240] : [0, 0, 0, 0],
  );
  const badgeOverlay = createSolidRgbaPng(44, 18, () => [24, 118, 108, 225]);

  const rendered = await renderWithCloudflareImages(images, {
    baseBytes: basePng,
    width: dims.width,
    height: dims.height,
    fit: "cover",
    gravity: "auto",
    format: profile.format,
    quality: profile.quality,
    overlays: [
      {
        bytes: logoOverlay,
        width: Math.round(dims.width * profile.logoMaxWidthRatio),
        height: Math.round(dims.height * profile.logoMaxHeightRatio),
        fit: "contain",
        bottom: Math.round(dims.height * profile.logoBottomRatio),
      },
      {
        bytes: badgeOverlay,
        width: 56,
        height: 24,
        fit: "contain",
        top: 16,
        left: 16,
      },
    ],
    texts: [
      {
        text: "8.7",
        color: "#FFFFFF",
        size: 16,
        top: 18,
        left: 26,
      },
    ],
  });
  isolateResourceTracker.recordTransforms(rendered.estimatedTransforms);

  if (!matchesRasterMagic(rendered.bytes, rendered.contentType)) {
    return new Response(JSON.stringify({ ok: false, error: "invalid_rendered_image" }), {
      status: 502,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "private, no-store",
      },
    });
  }

  const outInfo = await getImageInfo(images, rendered.bytes);
  const elapsedMs = Math.round(performance.now() - startedAt);
  return new Response(rendered.bytes, {
    status: 200,
    headers: {
      "content-type": rendered.contentType,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "x-unifiedposter-transforms": String(rendered.estimatedTransforms),
      "x-unifiedposter-render-ms": String(elapsedMs),
      "x-unifiedposter-text-rendered": String(rendered.textRendered),
      "x-unifiedposter-bytes": String(rendered.bytes.byteLength),
      "x-unifiedposter-dimensions": outInfo?.width && outInfo?.height ? `${outInfo.width}x${outInfo.height}` : "unknown",
    },
  });
}
