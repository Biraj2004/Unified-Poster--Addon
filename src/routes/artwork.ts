import { selectSafeFallback } from "../artwork/fallback.ts";
import { resolveArtworkForIdentity, type ProviderCredentials } from "../artwork/resolve.ts";
import { coalesceInflight } from "../cache/deduplicate.ts";
import { readEdgeCache, writeEdgeCache } from "../cache/edge.ts";
import { buildArtworkCacheKeys } from "../cache/keys.ts";
import { getFreshnessPolicy, shouldSkipRegeneration } from "../cache/refresh.ts";
import { readR2Artwork, writeR2Artwork } from "../cache/storage.ts";
import { normalizeEnvConfig, normalizeRenderProfile } from "../config/normalize.ts";
import { computeWeightedRating, parseWeightSpec } from "../enrichment/ratings.ts";
import { enrichIdentityWithCrosswalk } from "../identity/anime.ts";
import { DEFAULT_ANIME_CROSSWALK, type AnimeCrosswalkIndex } from "../identity/mappings.ts";
import { resolveBaseIdentity } from "../identity/resolve.ts";
import { resolveLogoSelection } from "../logos/resolve.ts";
import { fetchMdbListRatings } from "../providers/mdblist.ts";
import { composeArtwork } from "../render/compose.ts";
import { createSolidRgbaPng } from "../render/png-fixture.ts";
import { validateRenderedImage } from "../render/validate.ts";
import { isolateResourceTracker } from "../resources/accounting.ts";
import { evaluateRenderAdmission } from "../resources/admission.ts";
import { fetchBoundedRaster, validateExternalHttpsUrl, type UpstreamFetch } from "../shared/http.ts";
import { logArtworkEvent } from "../shared/logging.ts";

export interface ArtworkRouteDeps {
  readonly env: Record<string, unknown>;
  readonly fetchFn: UpstreamFetch;
  readonly credentials: ProviderCredentials;
  readonly crosswalkIndex?: AnimeCrosswalkIndex;
  readonly ctx?: ExecutionContext;
  readonly tenantScope?: string;
}

function artworkResponseHeaders(extra: Record<string, string>): Record<string, string> {
  return {
    "access-control-allow-origin": "*",
    "access-control-expose-headers":
      "x-unifiedposter-cache, x-unifiedposter-transforms, x-unifiedposter-art-source, x-unifiedposter-logo-action, x-unifiedposter-logo-reason, x-unifiedposter-draw-mode",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    ...extra,
  };
}

export async function handleArtworkRequest(
  request: Request,
  url: URL,
  deps: ArtworkRouteDeps,
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: artworkResponseHeaders({
        "access-control-allow-methods": "GET, HEAD, OPTIONS",
        "access-control-allow-headers": "Content-Type",
        "cache-control": "public, max-age=86400",
      }),
    });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: artworkResponseHeaders({ allow: "GET, HEAD, OPTIONS", "cache-control": "private, no-store" }),
    });
  }

  const runtime = normalizeEnvConfig(deps.env);
  isolateResourceTracker.recordRequest();

  const profile = normalizeRenderProfile(url.searchParams);
  if (!profile) {
    return new Response(JSON.stringify({ ok: false, error: "unsupported_shape" }), {
      status: 400,
      headers: artworkResponseHeaders({
        "content-type": "application/json; charset=utf-8",
        "cache-control": "private, no-store",
      }),
    });
  }

  const baseIdentity = resolveBaseIdentity({
    id: url.searchParams.get("id") || url.searchParams.get("stremio_id"),
    type: url.searchParams.get("type") ?? "movie",
    imdbId: url.searchParams.get("imdb_id"),
    tmdbId: url.searchParams.get("tmdb_id"),
    tvdbId: url.searchParams.get("tvdb_id"),
    kitsuId: url.searchParams.get("kitsu_id"),
    anilistId: url.searchParams.get("anilist_id"),
    malId: url.searchParams.get("mal_id"),
    season: url.searchParams.has("season") ? Number(url.searchParams.get("season")) : undefined,
    episode: url.searchParams.has("episode") ? Number(url.searchParams.get("episode")) : undefined,
  });

  if (!baseIdentity) {
    return new Response(JSON.stringify({ ok: false, error: "missing_identity" }), {
      status: 400,
      headers: artworkResponseHeaders({
        "content-type": "application/json; charset=utf-8",
        "cache-control": "private, no-store",
      }),
    });
  }

  const identity = enrichIdentityWithCrosswalk(
    baseIdentity,
    deps.crosswalkIndex ?? DEFAULT_ANIME_CROSSWALK,
  );

  const trustedFb = url.searchParams.get("fb");
  const wantPlaceholder =
    url.searchParams.get("placeholder") === "1" || url.searchParams.get("placeholder") === "true";
  const isHead = request.method === "HEAD";

  const buildNeutralPlaceholder = (reason: string): Response => {
    const w = profile.shape === "landscape" ? 160 : 100;
    const h = profile.shape === "landscape" ? 90 : 150;
    const bytes = createSolidRgbaPng(w, h, (x, y) => {
      const border = x < 2 || x >= w - 2 || y < 2 || y >= h - 2;
      if (border) return [38, 49, 64, 255];
      const cx = Math.abs(x - w / 2);
      const cy = Math.abs(y - h / 2);
      // Subtle centered emblem lines on dark charcoal slate
      if ((cy < 2 && cx < 16) || (cy >= 6 && cy < 8 && cx < 10)) {
        return [68, 86, 108, 255];
      }
      const grad = Math.round((y / h) * 10);
      return [17 + grad, 22 + grad, 30 + grad, 255];
    });
    return new Response(isHead ? null : bytes, {
      status: 200,
      headers: artworkResponseHeaders({
        "content-type": "image/png",
        "cache-control": "public, max-age=300",
        "x-unifiedposter-cache": "PLACEHOLDER",
        "x-unifiedposter-fallback": reason,
      }),
    });
  };

  const fallbackOnFailure = (permanent: boolean, reason: string): Response => {
    const decision = selectSafeFallback({
      trustedFallbackUrl: trustedFb,
      selfOrigin: url.origin,
      permanent,
      reason,
    });
    if (decision.type === "redirect" && decision.location) {
      return new Response(null, {
        status: 302,
        headers: artworkResponseHeaders({
          location: decision.location,
          "cache-control": decision.cacheControl,
          "x-unifiedposter-fallback": reason,
        }),
      });
    }
    if (
      wantPlaceholder &&
      profile.shape !== "logo" &&
      (reason === "artwork_unavailable" || reason === "ambiguous_identity")
    ) {
      return buildNeutralPlaceholder(reason);
    }
    return new Response(JSON.stringify({ ok: false, error: reason }), {
      status: decision.status,
      headers: artworkResponseHeaders({
        "content-type": "application/json; charset=utf-8",
        "cache-control": decision.cacheControl,
      }),
    });
  };

  if (identity.confidence === "ambiguous" || identity.confidence === "conflicting") {
    return fallbackOnFailure(true, "ambiguous_identity");
  }

  const currentYear = new Date().getUTCFullYear();
  const isRecentOrUpcoming =
    identity.releaseYear === undefined || identity.releaseYear >= currentYear;
  const freshness = getFreshnessPolicy(profile.shape, {
    hasDynamicRating: profile.portraitShowRating || (profile.shape === "landscape" && profile.landscapeShowBadge),
    isRecentOrUpcoming,
  });
  const isTenantScoped = Boolean(deps.tenantScope);
  const visibility = isTenantScoped ? "private" : "public";
  const mwSpec = url.searchParams.get("mw") ?? "";
  const twSpec = url.searchParams.get("tw") ?? "";
  const rdmSpec = url.searchParams.get("rdm") ?? "";
  const ratingWeightsSpec = mwSpec || twSpec || rdmSpec ? `${mwSpec}|${twSpec}|${rdmSpec}` : undefined;

  const preliminaryKeys = await buildArtworkCacheKeys({
    identity,
    profile,
    ratingWeightsSpec,
    tenantScope: deps.tenantScope,
  });

  const drawMode = request.headers.get("cf-ray") ? "production" : "local-sim";

  // L1 edge cache fast-path (shared only for public requests)
  if (!isTenantScoped) {
    const edgeHit = await readEdgeCache(preliminaryKeys.edgeCachePath);
    if (edgeHit) {
      const edgeHeaders = new Headers(edgeHit.headers);
      const edgeEtag = edgeHeaders.get("etag");
      const ifNoneMatch = request.headers.get("if-none-match");
      if (ifNoneMatch && edgeEtag && ifNoneMatch === edgeEtag) {
        await edgeHit.body?.cancel().catch(() => undefined);
        edgeHeaders.set("x-unifiedposter-cache", "EDGE_HIT_304");
        edgeHeaders.set("x-unifiedposter-draw-mode", drawMode);
        return new Response(null, { status: 304, headers: edgeHeaders });
      }
      edgeHeaders.set("x-unifiedposter-cache", "EDGE_HIT");
      edgeHeaders.set("x-unifiedposter-draw-mode", drawMode);
      if (request.method === "HEAD") {
        await edgeHit.body?.cancel().catch(() => undefined);
        return new Response(null, { status: edgeHit.status, headers: edgeHeaders });
      }
      return new Response(edgeHit.body, { status: edgeHit.status, headers: edgeHeaders });
    }
  }

  const bucket = deps.env.ARTWORK_BUCKET as R2Bucket | undefined;
  const r2Hit = await readR2Artwork(bucket, preliminaryKeys.primaryKey, { headOnly: isHead });
  if (bucket) isolateResourceTracker.recordR2ClassB(1);
  if (r2Hit && shouldSkipRegeneration(r2Hit, {}, freshness.r2MaxAgeMs)) {
    const cacheHeader = `${visibility}, max-age=${freshness.edgeMaxAgeSec}, stale-while-revalidate=${freshness.staleWhileRevalidateSec}`;
    const ifNoneMatch = request.headers.get("if-none-match");
    if (ifNoneMatch && r2Hit.etag && ifNoneMatch === r2Hit.etag) {
      if (r2Hit.body && "cancel" in r2Hit.body) {
        await r2Hit.body.cancel().catch(() => undefined);
      }
      return new Response(null, {
        status: 304,
        headers: artworkResponseHeaders({
          "cache-control": cacheHeader,
          etag: r2Hit.etag,
          "x-unifiedposter-cache": "R2_HIT_304",
          "x-unifiedposter-draw-mode": drawMode,
        }),
      });
    }
    const res = new Response(isHead ? null : r2Hit.body, {
      status: 200,
      headers: artworkResponseHeaders({
        "content-type": r2Hit.contentType,
        ...(r2Hit.size > 0 ? { "content-length": String(r2Hit.size) } : {}),
        "cache-control": cacheHeader,
        etag: r2Hit.etag,
        "x-unifiedposter-cache": "R2_HIT",
        "x-unifiedposter-draw-mode": drawMode,
      }),
    });
    if (!isTenantScoped && !isHead) {
      writeEdgeCache(preliminaryKeys.edgeCachePath, res, deps.ctx);
    }
    return res;
  }

  // Quota admission check before any upstream fanout or Images transformation.
  const estimatedTransformCost =
    profile.portraitShowRating || profile.shape === "landscape" ? 5 : 3;
  const admission = evaluateRenderAdmission(
    isolateResourceTracker.snapshot(),
    runtime.budgets,
    "foreground",
    estimatedTransformCost,
  );
  if (!admission.admitted) {
    const canReadLkg =
      bucket &&
      isolateResourceTracker.snapshot().monthlyR2ClassB < runtime.budgets.maxMonthlyR2ClassB;
    const lkgHit = canReadLkg
      ? await readR2Artwork(bucket, preliminaryKeys.lkgKey, { headOnly: isHead })
      : undefined;
    if (canReadLkg) isolateResourceTracker.recordR2ClassB(1);
    if (lkgHit) {
      return new Response(isHead ? null : lkgHit.body, {
        status: 200,
        headers: artworkResponseHeaders({
          "content-type": lkgHit.contentType,
          "cache-control": `${visibility}, max-age=3600`,
          "x-unifiedposter-cache": "LKG_HIT",
          "x-unifiedposter-admission": admission.reason,
        }),
      });
    }
    logArtworkEvent({
      event: "artwork_admission_denied",
      shape: profile.shape,
      fallbackReason: admission.reason,
      status: 503,
    });
    return fallbackOnFailure(false, admission.reason);
  }

  const coalesced = await coalesceInflight(preliminaryKeys.primaryKey, async () => {
    const deadlineSignal = AbortSignal.timeout(4_200);
    const art = await resolveArtworkForIdentity(
      deps.fetchFn,
      identity,
      profile,
      deps.credentials,
      { signal: deadlineSignal, trustedFallbackUrl: trustedFb ?? undefined },
    );

    if (!art.selected) {
      return { ok: false as const, permanent: true, reason: "artwork_unavailable" };
    }

    const baseUrl = validateExternalHttpsUrl(art.selected.url);
    if (!baseUrl) {
      return { ok: false as const, permanent: true, reason: "invalid_artwork_url" };
    }

    const baseFetched = await fetchBoundedRaster(deps.fetchFn, baseUrl, {
      timeoutMs: 2600,
      signal: deadlineSignal,
    });
    if (!baseFetched.ok) {
      return {
        ok: false as const,
        permanent: baseFetched.reason === "not_found" || baseFetched.reason === "invalid_image",
        reason: `base_${baseFetched.reason}`,
      };
    }

    const enrichedLogoIdentity = {
      ...identity,
      originalLanguage: art.originalLanguage ?? identity.originalLanguage,
      releaseYear: art.releaseYear ?? identity.releaseYear,
    };

    const logoDecision = resolveLogoSelection(art.logos, enrichedLogoIdentity, profile, {
      selectedArtwork: art.selected,
    });

    let logoBytes: Uint8Array | undefined;
    let logoDims: { width: number; height: number } | undefined;
    if (logoDecision.action === "apply_logo" && logoDecision.selectedLogo) {
      const lUrl = validateExternalHttpsUrl(logoDecision.selectedLogo.url);
      if (lUrl) {
        const lRes = await fetchBoundedRaster(deps.fetchFn, lUrl, {
          timeoutMs: 1800,
          signal: deadlineSignal,
        });
        if (lRes.ok) {
          logoBytes = lRes.bytes;
          if (logoDecision.selectedLogo.width && logoDecision.selectedLogo.height) {
            logoDims = {
              width: logoDecision.selectedLogo.width,
              height: logoDecision.selectedLogo.height,
            };
          }
        }
      }
    }

    let ratingLabel: string | undefined;
    const needsRating =
      profile.portraitShowRating ||
      (profile.shape === "landscape" && profile.landscapeShowBadge);
    if (needsRating && deps.credentials.mdblistApiKey && identity.externalIds.imdbId) {
      const mdb = await fetchMdbListRatings(
        deps.fetchFn,
        deps.credentials.mdblistApiKey,
        identity.externalIds.imdbId,
        identity.contentType,
        deadlineSignal,
      );
      if (mdb.status === "ok" && mdb.data) {
        const weightParam =
          identity.contentType === "movie"
            ? url.searchParams.get("mw") ?? "lb:.99,tk:.01"
            : url.searchParams.get("tw") ?? "tk:.8,rt:.2";
        const score = computeWeightedRating(mdb.data.ratings, parseWeightSpec(weightParam), {
          fallbackToImdb: true,
        });
        if (score) ratingLabel = score.score10;
      }
    }

    const seasonLabel =
      identity.isAnime &&
      ((identity.seasonNumber !== undefined && identity.seasonNumber > 1) ||
        (identity.courNumber !== undefined && identity.courNumber > 1))
        ? `S${identity.seasonNumber ?? 1}${identity.courNumber && identity.courNumber > 1 ? `P${identity.courNumber}` : ""}`
        : undefined;

    const swapToTitledFallback = async (reasonOverride: string) => {
      const titledAlt =
        profile.shape === "poster" && art.selected?.isTextless === true
          ? art.candidates.find((c) => c.isTextless === false && c.url !== art.selected?.url)
          : undefined;
      if (!titledAlt) return undefined;
      const altUrl = validateExternalHttpsUrl(titledAlt.url);
      if (!altUrl) return undefined;
      const altFetched = await fetchBoundedRaster(deps.fetchFn, altUrl, {
        timeoutMs: 2200,
        signal: deadlineSignal,
      });
      if (!altFetched.ok) return undefined;
      const altCheck = await validateRenderedImage(altFetched.bytes, altFetched.contentType);
      if (!altCheck.valid) return undefined;
      return {
        ok: true as const,
        bytes: altFetched.bytes,
        contentType: altFetched.contentType,
        digest: altCheck.digest ?? "0",
        sourceUrl: titledAlt.url,
        artSource: titledAlt.source,
        logoAction: "keep_original_artwork" as const,
        logoReason: reasonOverride,
        ratingLabel,
        transforms: 0,
        usedImagesBinding: false,
      };
    };

    const images = deps.env.IMAGES as ImagesBinding | undefined;
    if (!images || typeof images.input !== "function") {
      const titledRes = await swapToTitledFallback("no_images_binding_titled_fallback");
      if (titledRes) return titledRes;
      const check = await validateRenderedImage(baseFetched.bytes, baseFetched.contentType);
      if (!check.valid) {
        return { ok: false as const, permanent: true, reason: check.reason ?? "invalid_image" };
      }
      return {
        ok: true as const,
        bytes: baseFetched.bytes,
        contentType: baseFetched.contentType,
        digest: check.digest ?? "0",
        sourceUrl: art.selected.url,
        artSource: art.selected.source,
        logoAction: logoDecision.action,
        logoReason: logoDecision.reason,
        ratingLabel,
        transforms: 0,
        usedImagesBinding: false,
      };
    }

    if (art.selected.isTextless === true && (!logoBytes || admission.simplifyOverlays)) {
      const titledRes = await swapToTitledFallback(
        !logoBytes ? "logo_unavailable_titled_fallback" : "quota_simplified_titled_fallback",
      );
      if (titledRes) return titledRes;
    }

    try {
      const composed = await composeArtwork(images, {
        profile,
        baseBytes: baseFetched.bytes,
        logoBytes,
        logoDimensions: logoDims,
        ratingLabel,
        seasonLabel,
        allowOverlays: !admission.simplifyOverlays,
      });
      isolateResourceTracker.recordTransforms(composed.rendered.estimatedTransforms);

      return {
        ok: true as const,
        bytes: composed.rendered.bytes,
        contentType: composed.rendered.contentType,
        digest: composed.digest,
        sourceUrl: art.selected.url,
        artSource: art.selected.source,
        logoAction: logoBytes ? logoDecision.action : "no_logo",
        logoReason: logoBytes ? logoDecision.reason : logoDecision.reason,
        ratingLabel,
        transforms: composed.rendered.estimatedTransforms,
        usedImagesBinding: true,
      };
    } catch {
      const titledRes = await swapToTitledFallback("images_render_failed_titled_fallback");
      if (titledRes) return titledRes;
      isolateResourceTracker.markDegraded(true);
      return { ok: false as const, permanent: false, reason: "images_render_failed" };
    }
  });

  if (!coalesced.value.ok) {
    const canReadLkg =
      bucket &&
      isolateResourceTracker.snapshot().monthlyR2ClassB < runtime.budgets.maxMonthlyR2ClassB;
    const lkgHit = canReadLkg
      ? await readR2Artwork(bucket, preliminaryKeys.lkgKey, { headOnly: isHead })
      : undefined;
    if (canReadLkg) isolateResourceTracker.recordR2ClassB(1);
    if (lkgHit) {
      return new Response(isHead ? null : lkgHit.body, {
        status: 200,
        headers: artworkResponseHeaders({
          "content-type": lkgHit.contentType,
          "cache-control": `${visibility}, max-age=3600`,
          "x-unifiedposter-cache": "LKG_HIT",
          "x-unifiedposter-fallback": coalesced.value.reason,
        }),
      });
    }
    logArtworkEvent({
      event: "artwork_fallback",
      shape: profile.shape,
      fallbackReason: coalesced.value.reason,
    });
    return fallbackOnFailure(coalesced.value.permanent, coalesced.value.reason);
  }

  const cacheControl = `${visibility}, max-age=${freshness.edgeMaxAgeSec}, stale-while-revalidate=${freshness.staleWhileRevalidateSec}`;
  if (admission.allowR2Write && bucket && !coalesced.coalesced) {
    const writeTask = writeR2Artwork(bucket, preliminaryKeys.primaryKey, coalesced.value.bytes, {
      contentType: coalesced.value.contentType,
      cacheControl,
      sourceFingerprint: coalesced.value.sourceUrl,
      visibleRating: coalesced.value.ratingLabel,
      writeLkg: coalesced.value.usedImagesBinding && !admission.simplifyOverlays,
      lkgKey: preliminaryKeys.lkgKey,
    }).then((r) => {
      isolateResourceTracker.recordR2ClassA(r.writes, coalesced.value.ok ? coalesced.value.bytes.byteLength * r.writes : 0);
    });
    if (deps.ctx) deps.ctx.waitUntil(writeTask);
    else await writeTask;
  }

  const response = new Response(isHead ? null : coalesced.value.bytes, {
    status: 200,
    headers: artworkResponseHeaders({
      "content-type": coalesced.value.contentType,
      "cache-control": cacheControl,
      etag: `"${coalesced.value.digest}"`,
      "x-unifiedposter-cache": coalesced.coalesced ? "COALESCED" : "MISS",
      "x-unifiedposter-transforms": String(coalesced.value.transforms),
      "x-unifiedposter-art-source": coalesced.value.artSource,
      "x-unifiedposter-logo-action": coalesced.value.logoAction,
      "x-unifiedposter-logo-reason": coalesced.value.logoReason,
      "x-unifiedposter-draw-mode": drawMode,
    }),
  });
  if (!isTenantScoped && !isHead) {
    writeEdgeCache(preliminaryKeys.edgeCachePath, response, deps.ctx);
  }
  return response;
}
