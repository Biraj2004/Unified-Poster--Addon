import { buildEpisodeThumbnailPlan } from "../artwork/thumbnails.ts";
import { selectSafeFallback } from "../artwork/fallback.ts";
import { buildArtworkCacheKeys } from "../cache/keys.ts";
import { readR2Artwork, writeR2Artwork } from "../cache/storage.ts";
import { normalizeEnvConfig, normalizeRenderProfile } from "../config/normalize.ts";
import { resolveBaseIdentity } from "../identity/resolve.ts";
import { renderWithCloudflareImages } from "../render/images.ts";
import { createSolidRgbaPng } from "../render/png-fixture.ts";
import { getPresetDimensions } from "../render/presets.ts";
import { validateRenderedImage } from "../render/validate.ts";
import { isolateResourceTracker } from "../resources/accounting.ts";
import { evaluateRenderAdmission } from "../resources/admission.ts";
import { fetchBoundedRaster, type UpstreamFetch } from "../shared/http.ts";

function hexToRgba(hex: string, alpha = 228): readonly [number, number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [34, 197, 94, alpha];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
    alpha,
  ];
}

export async function handleThumbnailRequest(
  request: Request,
  url: URL,
  deps: {
    readonly env: Record<string, unknown>;
    readonly fetchFn: UpstreamFetch;
    readonly ctx?: ExecutionContext;
  },
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { allow: "GET, HEAD", "cache-control": "private, no-store" },
    });
  }

  const runtime = normalizeEnvConfig(deps.env);
  isolateResourceTracker.recordRequest();

  const identity = resolveBaseIdentity({
    id: url.searchParams.get("id") ?? url.searchParams.get("stremio_id"),
    type: url.searchParams.get("type") ?? "series",
    imdbId: url.searchParams.get("imdb_id"),
    tmdbId: url.searchParams.get("tmdb_id"),
    kitsuId: url.searchParams.get("kitsu_id"),
    season: url.searchParams.has("season") ? Number(url.searchParams.get("season")) : undefined,
    episode: url.searchParams.has("episode") ? Number(url.searchParams.get("episode")) : undefined,
  });

  if (!identity || !identity.episode?.episodeNumber) {
    return new Response(JSON.stringify({ ok: false, error: "missing_episode_identity" }), {
      status: 400,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
    });
  }

  const profileParams = new URLSearchParams(url.searchParams);
  profileParams.set("shape", "thumbnail");
  const profile = normalizeRenderProfile(profileParams);
  if (!profile) {
    return new Response(JSON.stringify({ ok: false, error: "unsupported_shape" }), {
      status: 400,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
    });
  }

  const epRatingRaw = url.searchParams.get("ep_rating");
  const plan = buildEpisodeThumbnailPlan({
    coordinates: identity.episode,
    rawStill: url.searchParams.get("still") ?? url.searchParams.get("fb"),
    verifiedFillerCode: url.searchParams.get("fill"),
    episodeRating: epRatingRaw ? Number(epRatingRaw) : undefined,
  });

  if (!plan) {
    const fb = selectSafeFallback({
      trustedFallbackUrl: url.searchParams.get("fb"),
      selfOrigin: url.origin,
      permanent: true,
      reason: "thumbnail_still_unavailable",
    });
    if (fb.type === "redirect" && fb.location) {
      return new Response(null, { status: 302, headers: { location: fb.location, "cache-control": fb.cacheControl } });
    }
    return new Response(JSON.stringify({ ok: false, error: fb.reason }), {
      status: fb.status,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": fb.cacheControl },
    });
  }

  const keys = await buildArtworkCacheKeys({
    identity,
    profile,
    sourceFingerprint: plan.stillUrl,
    visibleRating: `${plan.classification ?? ""}:${plan.episodeRatingLabel ?? ""}`,
  });

  const bucket = deps.env.ARTWORK_BUCKET as R2Bucket | undefined;
  const r2Hit = await readR2Artwork(bucket, keys.primaryKey);
  if (bucket) isolateResourceTracker.recordR2ClassB(1);
  if (r2Hit) {
    return new Response(request.method === "HEAD" ? null : r2Hit.bytes, {
      status: 200,
      headers: {
        "content-type": r2Hit.contentType,
        "cache-control": "public, max-age=86400, stale-while-revalidate=604800",
        "x-unifiedposter-cache": "R2_HIT",
        "access-control-allow-origin": "*",
      },
    });
  }

  const admission = evaluateRenderAdmission(
    isolateResourceTracker.snapshot(),
    runtime.budgets,
    "foreground",
    3,
  );
  if (!admission.admitted) {
    return new Response(null, {
      status: 302,
      headers: { location: plan.stillUrl, "cache-control": "private, no-store" },
    });
  }

  const stillFetched = await fetchBoundedRaster(deps.fetchFn, new URL(plan.stillUrl), {
    timeoutMs: 2500,
  });
  if (!stillFetched.ok) {
    return new Response(null, {
      status: 302,
      headers: { location: plan.stillUrl, "cache-control": "private, no-store" },
    });
  }

  const images = deps.env.IMAGES as ImagesBinding | undefined;
  if (!images || typeof images.input !== "function") {
    return new Response(request.method === "HEAD" ? null : stillFetched.bytes, {
      status: 200,
      headers: {
        "content-type": stillFetched.contentType,
        "cache-control": "public, max-age=3600",
        "x-unifiedposter-cache": "PASSTHROUGH",
      },
    });
  }

  const dims = getPresetDimensions("thumbnail", profile.preset);
  const overlays = [];
  const texts = [];

  if (plan.classificationLabel && plan.classificationColor) {
    const pillW = Math.min(130, Math.round(dims.width * 0.34));
    const pillH = 22;
    overlays.push({
      bytes: createSolidRgbaPng(pillW, pillH, () => hexToRgba(plan.classificationColor!)),
      width: pillW,
      height: pillH,
      fit: "cover" as const,
      top: 10,
      left: 10,
    });
    texts.push({
      text: plan.classificationLabel,
      color: "#090D12",
      size: 12,
      top: 14,
      left: 16,
    });
  }

  if (plan.episodeRatingLabel) {
    overlays.push({
      bytes: createSolidRgbaPng(46, 22, () => [12, 18, 24, 220] as const),
      width: 46,
      height: 22,
      fit: "cover" as const,
      bottom: 10,
      right: 10,
    });
    texts.push({
      text: plan.episodeRatingLabel,
      color: "#FFFFFF",
      size: 12,
      bottom: 14,
      right: 18,
    });
  }

  const rendered = await renderWithCloudflareImages(images, {
    baseBytes: stillFetched.bytes,
    width: dims.width,
    height: dims.height,
    fit: "cover",
    gravity: "auto",
    format: profile.format,
    quality: profile.quality,
    overlays,
    texts,
  });

  isolateResourceTracker.recordTransforms(rendered.estimatedTransforms);
  const validation = await validateRenderedImage(rendered.bytes, rendered.contentType);
  if (!validation.valid) {
    return new Response(null, {
      status: 302,
      headers: { location: plan.stillUrl, "cache-control": "private, no-store" },
    });
  }

  if (admission.allowR2Write && bucket) {
    const persist = writeR2Artwork(bucket, keys.primaryKey, rendered.bytes, {
      contentType: rendered.contentType,
      cacheControl: "public, max-age=86400, stale-while-revalidate=604800",
      sourceFingerprint: plan.stillUrl,
      writeLkg: true,
      lkgKey: keys.lkgKey,
    }).then((r) => {
      isolateResourceTracker.recordR2ClassA(r.writes, rendered.bytes.byteLength * r.writes);
    });
    if (deps.ctx) deps.ctx.waitUntil(persist);
    else await persist;
  }

  return new Response(request.method === "HEAD" ? null : rendered.bytes, {
    status: 200,
    headers: {
      "content-type": rendered.contentType,
      "cache-control": "public, max-age=86400, stale-while-revalidate=604800",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
      "x-unifiedposter-cache": "MISS",
      ...(plan.classification ? { "x-unifiedposter-filler": plan.classification } : {}),
    },
  });
}
