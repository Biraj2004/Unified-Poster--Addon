import { resolveArtworkForIdentity, type ProviderCredentials } from "../artwork/resolve.ts";
import { normalizeRenderProfile } from "../config/normalize.ts";
import { resolveBaseIdentity } from "../identity/resolve.ts";
import { resolveLogoSelection } from "../logos/resolve.ts";
import { matchesRasterMagic, renderWithCloudflareImages } from "../render/images.ts";
import { fetchBoundedRaster, validateExternalHttpsUrl, type UpstreamFetch } from "../shared/http.ts";

export async function handleLogoRequest(
  request: Request,
  url: URL,
  deps: {
    readonly env: Record<string, unknown>;
    readonly fetchFn: UpstreamFetch;
    readonly credentials: ProviderCredentials;
  },
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { allow: "GET, HEAD", "cache-control": "private, no-store" },
    });
  }

  const identity = resolveBaseIdentity({
    id: url.searchParams.get("id") ?? url.searchParams.get("stremio_id"),
    type: url.searchParams.get("type") ?? "movie",
    imdbId: url.searchParams.get("imdb_id"),
    tmdbId: url.searchParams.get("tmdb_id"),
    tvdbId: url.searchParams.get("tvdb_id"),
    kitsuId: url.searchParams.get("kitsu_id"),
    anilistId: url.searchParams.get("anilist_id"),
    malId: url.searchParams.get("mal_id"),
  });

  if (!identity) {
    return new Response(JSON.stringify({ ok: false, error: "missing_identity" }), {
      status: 400,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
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

  const artResult = await resolveArtworkForIdentity(
    deps.fetchFn,
    identity,
    profile,
    deps.credentials,
  );
  const logoChoice = resolveLogoSelection(artResult.logos, identity, profile, {
    standaloneLogo: true,
  });

  if (logoChoice.action !== "apply_logo" || !logoChoice.selectedLogo) {
    return new Response(JSON.stringify({ ok: false, error: "logo_unavailable" }), {
      status: 404,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=300" },
    });
  }

  const logoUrl = validateExternalHttpsUrl(logoChoice.selectedLogo.url);
  if (!logoUrl) {
    return new Response(JSON.stringify({ ok: false, error: "invalid_logo_url" }), {
      status: 502,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
    });
  }

  const fetched = await fetchBoundedRaster(deps.fetchFn, logoUrl, { timeoutMs: 2500 });
  if (!fetched.ok || !matchesRasterMagic(fetched.bytes, fetched.contentType)) {
    return new Response(JSON.stringify({ ok: false, error: "logo_fetch_failed" }), {
      status: 502,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
    });
  }

  // Standalone logo output preserves alpha transparency (PNG or lossless/alpha WebP, never JPEG).
  const outFormat = profile.format === "image/png" ? "image/png" : "image/webp";
  const images = deps.env.IMAGES as ImagesBinding | undefined;
  let finalBytes = fetched.bytes;
  let finalCt = fetched.contentType;

  if (images && typeof images.input === "function") {
    const rendered = await renderWithCloudflareImages(images, {
      baseBytes: fetched.bytes,
      width: 500,
      height: 220,
      fit: "contain",
      format: outFormat,
      quality: 90,
    });
    if (matchesRasterMagic(rendered.bytes, rendered.contentType)) {
      finalBytes = rendered.bytes;
      finalCt = rendered.contentType;
    }
  }

  return new Response(request.method === "HEAD" ? null : finalBytes, {
    status: 200,
    headers: {
      "content-type": finalCt,
      "cache-control": "public, max-age=86400, stale-while-revalidate=604800",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
      "x-unifiedposter-logo-lang": logoChoice.selectedLogo.language ?? "neutral",
      "x-unifiedposter-logo-source": logoChoice.selectedLogo.source,
    },
  });
}
