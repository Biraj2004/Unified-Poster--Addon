import { resolveArtworkForIdentity, type ProviderCredentials } from "../artwork/resolve.ts";
import { coalesceInflight } from "../cache/deduplicate.ts";
import { readEdgeCache, writeEdgeCache } from "../cache/edge.ts";
import { buildArtworkCacheKeys } from "../cache/keys.ts";
import { getFreshnessPolicy, shouldSkipRegeneration } from "../cache/refresh.ts";
import { readR2Artwork, writeR2Artwork } from "../cache/storage.ts";
import { normalizeEnvConfig, normalizeRenderProfile } from "../config/normalize.ts";
import { enrichIdentityWithCrosswalk } from "../identity/anime.ts";
import { DEFAULT_ANIME_CROSSWALK, type AnimeCrosswalkIndex } from "../identity/mappings.ts";
import { resolveBaseIdentity } from "../identity/resolve.ts";
import { resolveLogoSelection } from "../logos/resolve.ts";
import { matchesRasterMagic, renderWithCloudflareImages } from "../render/images.ts";
import { isolateResourceTracker } from "../resources/accounting.ts";
import { evaluateRenderAdmission } from "../resources/admission.ts";
import { fetchBoundedRaster, validateExternalHttpsUrl, type UpstreamFetch } from "../shared/http.ts";

export async function handleLogoRequest(
  request: Request,
  url: URL,
  deps: {
    readonly env: Record<string, unknown>;
    readonly fetchFn: UpstreamFetch;
    readonly credentials: ProviderCredentials;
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
    type: url.searchParams.get("type") ?? "movie",
    imdbId: url.searchParams.get("imdb_id"),
    tmdbId: url.searchParams.get("tmdb_id"),
    tvdbId: url.searchParams.get("tvdb_id"),
    kitsuId: url.searchParams.get("kitsu_id"),
    anilistId: url.searchParams.get("anilist_id"),
    malId: url.searchParams.get("mal_id"),
    season: url.searchParams.has("season") ? Number(url.searchParams.get("season")) : undefined,
  });

  if (!baseIdentity) {
    return new Response(JSON.stringify({ ok: false, error: "missing_identity" }), {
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
  profileParams.set("shape", "logo");
  const profile = normalizeRenderProfile(profileParams);
  if (!profile) {
    return new Response(JSON.stringify({ ok: false, error: "unsupported_shape" }), {
      status: 400,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
    });
  }

  const normalizedOutFormat = profile.format === "image/png" ? "image/png" : "image/webp";
  const effectiveProfile = { ...profile, format: normalizedOutFormat } as const;
  const currentYear = new Date().getUTCFullYear();
  const isRecentOrUpcoming =
    identity.releaseYear === undefined || identity.releaseYear >= currentYear;
  const freshness = getFreshnessPolicy("logo", { isRecentOrUpcoming });
  const isTenantScoped = Boolean(deps.tenantScope);
  const visibility = isTenantScoped ? "private" : "public";
  const isHead = request.method === "HEAD";

  const keys = await buildArtworkCacheKeys({
    identity,
    profile: effectiveProfile,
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
  if (r2Hit && shouldSkipRegeneration(r2Hit, {}, freshness.r2MaxAgeMs)) {
    const cacheHeader = `${visibility}, max-age=${freshness.edgeMaxAgeSec}, stale-while-revalidate=${freshness.staleWhileRevalidateSec}`;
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
        "access-control-allow-origin": "*",
        "x-content-type-options": "nosniff",
        "x-unifiedposter-cache": "R2_HIT",
      },
    });
    if (!isTenantScoped && !isHead) writeEdgeCache(keys.edgeCachePath, res, deps.ctx);
    return res;
  }

  const admission = evaluateRenderAdmission(
    isolateResourceTracker.snapshot(),
    runtime.budgets,
    "foreground",
    1,
  );
  if (!admission.admitted) {
    return new Response(JSON.stringify({ ok: false, error: admission.reason }), {
      status: 503,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
    });
  }

  const coalesced = await coalesceInflight(keys.primaryKey, async () => {
    const signal = AbortSignal.timeout(4_500);
    const artResult = await resolveArtworkForIdentity(
      deps.fetchFn,
      identity,
      effectiveProfile,
      deps.credentials,
      { signal },
    );
    const enrichedLogoIdentity = {
      ...identity,
      originalLanguage: artResult.originalLanguage ?? identity.originalLanguage,
      releaseYear: artResult.releaseYear ?? identity.releaseYear,
    };
    const logoChoice = resolveLogoSelection(artResult.logos, enrichedLogoIdentity, effectiveProfile, {
      standaloneLogo: true,
    });

    if (logoChoice.action !== "apply_logo" || !logoChoice.selectedLogo) {
      return {
        ok: false as const,
        status: 404,
        error: "logo_unavailable",
        cacheControl: "public, max-age=60, stale-while-revalidate=60",
      };
    }

    const candidates = logoChoice.candidates && logoChoice.candidates.length > 0
      ? logoChoice.candidates.slice(0, 2)
      : [logoChoice.selectedLogo];

    let chosenCandidate = candidates[0]!;
    let fetchedLogoUrl: URL | undefined;
    let fetchedBytes: Uint8Array | undefined;
    let fetchedCt = "image/png";

    for (const candidate of candidates) {
      const candidateUrl = validateExternalHttpsUrl(candidate.url);
      if (!candidateUrl) continue;
      const attempt = await fetchBoundedRaster(deps.fetchFn, candidateUrl, { timeoutMs: 2800, signal });
      if (attempt.ok && matchesRasterMagic(attempt.bytes, attempt.contentType)) {
        chosenCandidate = candidate;
        fetchedLogoUrl = candidateUrl;
        fetchedBytes = attempt.bytes;
        fetchedCt = attempt.contentType;
        break;
      }
    }

    if (!fetchedLogoUrl || !fetchedBytes) {
      return { ok: false as const, status: 502, error: "logo_fetch_failed", cacheControl: "private, no-store" };
    }

    // Standalone logo output preserves alpha transparency (PNG or lossless/alpha WebP, never JPEG).
    const images = deps.env.IMAGES as ImagesBinding | undefined;
    let finalBytes = fetchedBytes;
    let finalCt = fetchedCt;

    if (images && typeof images.input === "function") {
      try {
        const rendered = await renderWithCloudflareImages(images, {
          baseBytes: fetchedBytes,
          width: 500,
          height: 220,
          fit: "contain",
          format: normalizedOutFormat,
          quality: 90,
        });
        isolateResourceTracker.recordTransforms(rendered.estimatedTransforms);
        if (matchesRasterMagic(rendered.bytes, rendered.contentType)) {
          finalBytes = rendered.bytes;
          finalCt = rendered.contentType;
        }
      } catch {
        isolateResourceTracker.markDegraded(true);
        // Keep validated original raster logo if Images transform fails.
      }
    }

    return {
      ok: true as const,
      bytes: finalBytes,
      contentType: finalCt,
      sourceUrl: fetchedLogoUrl.href,
      lang: chosenCandidate.language ?? "neutral",
      source: chosenCandidate.source,
    };
  });

  if (!coalesced.value.ok) {
    return new Response(JSON.stringify({ ok: false, error: coalesced.value.error }), {
      status: coalesced.value.status,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": coalesced.value.cacheControl,
      },
    });
  }

  const cacheControl = `${visibility}, max-age=${freshness.edgeMaxAgeSec}, stale-while-revalidate=${freshness.staleWhileRevalidateSec}`;
  if (admission.allowR2Write && bucket && !coalesced.coalesced) {
    const writeTask = writeR2Artwork(bucket, keys.primaryKey, coalesced.value.bytes, {
      contentType: coalesced.value.contentType,
      cacheControl,
      sourceFingerprint: coalesced.value.sourceUrl,
      writeLkg: false,
    }).then((r) => {
      isolateResourceTracker.recordR2ClassA(r.writes, coalesced.value.ok ? coalesced.value.bytes.byteLength * r.writes : 0);
    });
    if (deps.ctx) deps.ctx.waitUntil(writeTask);
    else await writeTask;
  }

  const response = new Response(isHead ? null : coalesced.value.bytes, {
    status: 200,
    headers: {
      "content-type": coalesced.value.contentType,
      "cache-control": cacheControl,
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
      "x-unifiedposter-cache": coalesced.coalesced ? "COALESCED" : "MISS",
      "x-unifiedposter-logo-lang": coalesced.value.lang,
      "x-unifiedposter-logo-source": coalesced.value.source,
    },
  });
  if (!isTenantScoped && !isHead) writeEdgeCache(keys.edgeCachePath, response, deps.ctx);
  return response;
}
