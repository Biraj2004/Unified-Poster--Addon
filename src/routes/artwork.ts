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
import type { AnimeCrosswalkIndex } from "../identity/mappings.ts";
import { resolveBaseIdentity } from "../identity/resolve.ts";
import { resolveLogoSelection } from "../logos/resolve.ts";
import { fetchMdbListRatings } from "../providers/mdblist.ts";
import { composeArtwork } from "../render/compose.ts";
import { validateRenderedImage } from "../render/validate.ts";
import { isolateResourceTracker } from "../resources/accounting.ts";
import { evaluateRenderAdmission } from "../resources/admission.ts";
import { fetchBoundedRaster, validateExternalHttpsUrl, type UpstreamFetch } from "../shared/http.ts";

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
    id: url.searchParams.get("id") ?? url.searchParams.get("stremio_id"),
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

  const identity = deps.crosswalkIndex
    ? enrichIdentityWithCrosswalk(baseIdentity, deps.crosswalkIndex)
    : baseIdentity;

  const trustedFb = url.searchParams.get("fb");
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

  const freshness = getFreshnessPolicy(profile.shape, {
    hasDynamicRating: profile.portraitShowRating || (profile.shape === "landscape" && profile.landscapeShowBadge),
  });

  const preliminaryKeys = await buildArtworkCacheKeys({
    identity,
    profile,
    tenantScope: deps.tenantScope,
  });

  // L1 edge cache fast-path
  const edgeHit = await readEdgeCache(preliminaryKeys.edgeCachePath);
  if (edgeHit) {
    if (request.method === "HEAD") {
      await edgeHit.body?.cancel().catch(() => undefined);
      return new Response(null, { status: edgeHit.status, headers: edgeHit.headers });
    }
    return edgeHit;
  }

  const bucket = deps.env.ARTWORK_BUCKET as R2Bucket | undefined;
  const r2Hit = await readR2Artwork(bucket, preliminaryKeys.primaryKey);
  if (bucket) isolateResourceTracker.recordR2ClassB(1);
  if (r2Hit && shouldSkipRegeneration(r2Hit, {}, freshness.r2MaxAgeMs)) {
    const cacheHeader = `public, max-age=${freshness.edgeMaxAgeSec}, stale-while-revalidate=${freshness.staleWhileRevalidateSec}`;
    const res = new Response(request.method === "HEAD" ? null : r2Hit.bytes, {
      status: 200,
      headers: artworkResponseHeaders({
        "content-type": r2Hit.contentType,
        "cache-control": cacheHeader,
        etag: r2Hit.etag,
        "x-unifiedposter-cache": "R2_HIT",
      }),
    });
    writeEdgeCache(preliminaryKeys.edgeCachePath, res, deps.ctx);
    return res;
  }

  // Quota admission check before any upstream fanout or Images transformation.
  const admission = evaluateRenderAdmission(
    isolateResourceTracker.snapshot(),
    runtime.budgets,
    "foreground",
    3,
  );
  if (!admission.admitted) {
    const lkgHit = await readR2Artwork(bucket, preliminaryKeys.lkgKey);
    if (bucket) isolateResourceTracker.recordR2ClassB(1);
    if (lkgHit) {
      return new Response(request.method === "HEAD" ? null : lkgHit.bytes, {
        status: 200,
        headers: artworkResponseHeaders({
          "content-type": lkgHit.contentType,
          "cache-control": "public, max-age=3600",
          "x-unifiedposter-cache": "LKG_HIT",
          "x-unifiedposter-admission": admission.reason,
        }),
      });
    }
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

    const logoDecision = resolveLogoSelection(art.logos, identity, profile, {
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
      identity.isAnime && identity.seasonNumber && identity.seasonNumber > 1
        ? `S${identity.seasonNumber}`
        : undefined;

    const images = deps.env.IMAGES as ImagesBinding | undefined;
    if (!images || typeof images.input !== "function") {
      const check = await validateRenderedImage(baseFetched.bytes, baseFetched.contentType);
      if (!check.valid) {
        return { ok: false as const, permanent: true, reason: check.reason ?? "invalid_image" };
      }
      return {
        ok: true as const,
        bytes: baseFetched.bytes,
        contentType: baseFetched.contentType,
        sourceUrl: art.selected.url,
        ratingLabel,
        transforms: 0,
      };
    }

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
      sourceUrl: art.selected.url,
      ratingLabel,
      transforms: composed.rendered.estimatedTransforms,
    };
  });

  if (!coalesced.value.ok) {
    const lkgHit = await readR2Artwork(bucket, preliminaryKeys.lkgKey);
    if (bucket) isolateResourceTracker.recordR2ClassB(1);
    if (lkgHit) {
      return new Response(request.method === "HEAD" ? null : lkgHit.bytes, {
        status: 200,
        headers: artworkResponseHeaders({
          "content-type": lkgHit.contentType,
          "cache-control": "public, max-age=3600",
          "x-unifiedposter-cache": "LKG_HIT",
          "x-unifiedposter-fallback": coalesced.value.reason,
        }),
      });
    }
    return fallbackOnFailure(coalesced.value.permanent, coalesced.value.reason);
  }

  const cacheControl = `public, max-age=${freshness.edgeMaxAgeSec}, stale-while-revalidate=${freshness.staleWhileRevalidateSec}`;
  if (admission.allowR2Write && bucket && !coalesced.coalesced) {
    const writeTask = writeR2Artwork(bucket, preliminaryKeys.primaryKey, coalesced.value.bytes, {
      contentType: coalesced.value.contentType,
      cacheControl,
      sourceFingerprint: coalesced.value.sourceUrl,
      visibleRating: coalesced.value.ratingLabel,
      writeLkg: true,
      lkgKey: preliminaryKeys.lkgKey,
    }).then((r) => {
      isolateResourceTracker.recordR2ClassA(r.writes, coalesced.value.ok ? coalesced.value.bytes.byteLength * r.writes : 0);
    });
    if (deps.ctx) deps.ctx.waitUntil(writeTask);
    else await writeTask;
  }

  const response = new Response(request.method === "HEAD" ? null : coalesced.value.bytes, {
    status: 200,
    headers: artworkResponseHeaders({
      "content-type": coalesced.value.contentType,
      "cache-control": cacheControl,
      "x-unifiedposter-cache": coalesced.coalesced ? "COALESCED" : "MISS",
      "x-unifiedposter-transforms": String(coalesced.value.transforms),
    }),
  });
  writeEdgeCache(preliminaryKeys.edgeCachePath, response, deps.ctx);
  return response;
}
