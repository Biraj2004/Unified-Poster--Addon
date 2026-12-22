import { selectSafeFallback } from "../artwork/fallback.ts";
import { resolveArtworkForIdentity, type ProviderCredentials } from "../artwork/resolve.ts";
import { buildEpisodeThumbnailPlan, resolveSafeEpisodeStillUrl } from "../artwork/thumbnails.ts";
import { coalesceInflight } from "../cache/deduplicate.ts";
import { readEdgeCache, writeEdgeCache } from "../cache/edge.ts";
import { buildArtworkCacheKeys } from "../cache/keys.ts";
import { readR2Artwork, writeR2Artwork } from "../cache/storage.ts";
import { normalizeEnvConfig, normalizeRenderProfile } from "../config/normalize.ts";
import { enrichIdentityWithCrosswalk } from "../identity/anime.ts";
import { DEFAULT_ANIME_CROSSWALK, type AnimeCrosswalkIndex } from "../identity/mappings.ts";
import { resolveBaseIdentity } from "../identity/resolve.ts";
import { renderWithCloudflareImages } from "../render/images.ts";
import { createNeutralSlatePng, createSolidRgbaPng } from "../render/png-fixture.ts";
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
    readonly credentials?: ProviderCredentials;
    readonly crosswalkIndex?: AnimeCrosswalkIndex;
    readonly ctx?: ExecutionContext;
    readonly tenantScope?: string;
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

  const baseIdentity = resolveBaseIdentity({
    id: url.searchParams.get("id") || url.searchParams.get("stremio_id"),
    type: url.searchParams.get("type") ?? "series",
    imdbId: url.searchParams.get("imdb_id"),
    tmdbId: url.searchParams.get("tmdb_id"),
    tvdbId: url.searchParams.get("tvdb_id"),
    kitsuId: url.searchParams.get("kitsu_id"),
    anilistId: url.searchParams.get("anilist_id"),
    malId: url.searchParams.get("mal_id"),
    season: url.searchParams.has("season") ? Number(url.searchParams.get("season")) : undefined,
    episode: url.searchParams.has("episode") ? Number(url.searchParams.get("episode")) : undefined,
  });

  if (!baseIdentity || !baseIdentity.episode?.episodeNumber) {
    return new Response(JSON.stringify({ ok: false, error: "missing_episode_identity" }), {
      status: 400,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
    });
  }

  const identity = enrichIdentityWithCrosswalk(
    baseIdentity,
    deps.crosswalkIndex ?? DEFAULT_ANIME_CROSSWALK,
  );
  if (identity.confidence === "ambiguous" || identity.confidence === "conflicting") {
    return new Response(JSON.stringify({ ok: false, error: "ambiguous_identity" }), {
      status: 404,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=300" },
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

  const isTenantScoped = Boolean(deps.tenantScope);
  const visibility = isTenantScoped ? "private" : "public";
  const isHead = request.method === "HEAD";
  const epRatingRaw = url.searchParams.get("ep_rating");
  const wantBackdropFallback =
    url.searchParams.get("backdrop_fallback") === "1" ||
    url.searchParams.get("backdrop_fallback") === "true" ||
    url.searchParams.get("fb_backdrop") === "1";
  const wantPlaceholder =
    url.searchParams.get("placeholder") === "1" || url.searchParams.get("placeholder") === "true";

  let rawStill = resolveSafeEpisodeStillUrl(url.searchParams.get("still") ?? url.searchParams.get("fb"));
  if (!rawStill && deps.credentials) {
    const stillArt = await resolveArtworkForIdentity(
      deps.fetchFn,
      identity,
      profile,
      deps.credentials,
      { signal: AbortSignal.timeout(2_500) },
    );
    const stillCand = stillArt.candidates.find(
      (c) => c.kind === "thumbnail" && resolveSafeEpisodeStillUrl(c.url),
    );
    if (stillCand) {
      rawStill = stillCand.url;
    } else if (wantBackdropFallback) {
      const bgCand = stillArt.candidates.find(
        (c) => (c.kind === "backdrop" || c.kind === "landscape") && resolveSafeEpisodeStillUrl(c.url),
      );
      if (bgCand) rawStill = bgCand.url;
    }
  }

  const plan = buildEpisodeThumbnailPlan({
    coordinates: identity.episode!,
    rawStill,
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
    if (wantPlaceholder) {
      const bytes = createNeutralSlatePng(160, 90);
      return new Response(isHead ? null : bytes, {
        status: 200,
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=300",
          "access-control-allow-origin": "*",
          "x-content-type-options": "nosniff",
          "x-unifiedposter-cache": "PLACEHOLDER",
          "x-unifiedposter-fallback": "thumbnail_still_unavailable",
        },
      });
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
    tenantScope: deps.tenantScope,
  });

  if (!isTenantScoped) {
    const edgeHit = await readEdgeCache(keys.edgeCachePath);
    if (edgeHit) {
      if (isHead) {
        await edgeHit.body?.cancel().catch(() => undefined);
        return new Response(null, { status: edgeHit.status, headers: edgeHit.headers });
      }
      return edgeHit;
    }
  }

  const bucket = deps.env.ARTWORK_BUCKET as R2Bucket | undefined;
  const r2Hit = await readR2Artwork(bucket, keys.primaryKey, { headOnly: isHead });
  if (bucket) isolateResourceTracker.recordR2ClassB(1);
  if (r2Hit) {
    const cacheHeader = `${visibility}, max-age=86400, stale-while-revalidate=604800`;
    const ifNoneMatch = request.headers.get("if-none-match");
    if (ifNoneMatch && r2Hit.etag && ifNoneMatch === r2Hit.etag) {
      if (r2Hit.body && "cancel" in r2Hit.body) {
        await r2Hit.body.cancel().catch(() => undefined);
      }
      return new Response(null, {
        status: 304,
        headers: {
          "cache-control": cacheHeader,
          etag: r2Hit.etag,
          "access-control-allow-origin": "*",
          "x-content-type-options": "nosniff",
          "x-unifiedposter-cache": "R2_HIT_304",
        },
      });
    }
    const res = new Response(isHead ? null : r2Hit.body, {
      status: 200,
      headers: {
        "content-type": r2Hit.contentType,
        ...(r2Hit.size > 0 ? { "content-length": String(r2Hit.size) } : {}),
        "cache-control": cacheHeader,
        etag: r2Hit.etag,
        "x-unifiedposter-cache": "R2_HIT",
        "access-control-allow-origin": "*",
        "x-content-type-options": "nosniff",
      },
    });
    if (!isTenantScoped && !isHead) writeEdgeCache(keys.edgeCachePath, res, deps.ctx);
    return res;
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

  const coalesced = await coalesceInflight(keys.primaryKey, async () => {
    const stillFetched = await fetchBoundedRaster(deps.fetchFn, new URL(plan.stillUrl), {
      timeoutMs: 2500,
    });
    if (!stillFetched.ok) {
      return { ok: false as const, redirect: plan.stillUrl };
    }

    const images = deps.env.IMAGES as ImagesBinding | undefined;
    if (!images || typeof images.input !== "function") {
      return {
        ok: true as const,
        bytes: stillFetched.bytes,
        contentType: stillFetched.contentType,
        cacheTag: "PASSTHROUGH",
      };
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

    if (plan.episodeRatingLabel && !admission.simplifyOverlays) {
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

    try {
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
        return { ok: false as const, redirect: plan.stillUrl };
      }

      return {
        ok: true as const,
        bytes: rendered.bytes,
        contentType: rendered.contentType,
        cacheTag: "MISS",
      };
    } catch {
      isolateResourceTracker.markDegraded(true);
      return { ok: false as const, redirect: plan.stillUrl };
    }
  });

  if (!coalesced.value.ok) {
    return new Response(null, {
      status: 302,
      headers: { location: coalesced.value.redirect, "cache-control": "private, no-store" },
    });
  }

  const cacheControl = `${visibility}, max-age=86400, stale-while-revalidate=604800`;
  if (admission.allowR2Write && bucket && !coalesced.coalesced && coalesced.value.cacheTag === "MISS") {
    const persist = writeR2Artwork(bucket, keys.primaryKey, coalesced.value.bytes, {
      contentType: coalesced.value.contentType,
      cacheControl,
      sourceFingerprint: plan.stillUrl,
      writeLkg: false,
    }).then((r) => {
      isolateResourceTracker.recordR2ClassA(r.writes, coalesced.value.ok ? coalesced.value.bytes.byteLength * r.writes : 0);
    });
    if (deps.ctx) deps.ctx.waitUntil(persist);
    else await persist;
  }

  const res = new Response(isHead ? null : coalesced.value.bytes, {
    status: 200,
    headers: {
      "content-type": coalesced.value.contentType,
      "cache-control": cacheControl,
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
      "x-unifiedposter-cache": coalesced.coalesced ? "COALESCED" : coalesced.value.cacheTag,
      ...(plan.classification ? { "x-unifiedposter-filler": plan.classification } : {}),
    },
  });
  if (!isTenantScoped && !isHead) writeEdgeCache(keys.edgeCachePath, res, deps.ctx);
  return res;
}
