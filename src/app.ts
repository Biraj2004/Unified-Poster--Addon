import type { ProviderCredentials } from "./artwork/resolve.ts";
import { normalizeEnvConfig } from "./config/normalize.ts";
import { acceptsHtmlErrorPage, htmlErrorPageResponse } from "./shared/errorPage.ts";
import { DEFAULT_ANIME_CROSSWALK } from "./identity/mappings.ts";
import { buildIntegrationTemplates } from "./integrations/templates.ts";
import { isolateResourceTracker } from "./resources/accounting.ts";
import { evaluateQuotaTier } from "./resources/budgets.ts";
import { handleArtworkRequest } from "./routes/artwork.ts";
import { handleHealthRequest } from "./routes/health.ts";
import { handleLogoRequest } from "./routes/logo.ts";
import { handlePocRenderRequest } from "./routes/poc.ts";
import { handleSearchRequest } from "./routes/search.ts";
import { handleThumbnailRequest } from "./routes/thumbnail.ts";
import { extractBearerOrHeaderToken, timingSafeSecretMatch } from "./security/auth.ts";
import {
  deriveHmacKey,
  sealTenantConfig,
  unsealTenantConfig,
  verifyArtworkSignature,
} from "./security/signing.ts";
import {
  checkRateLimit,
  isSameOriginWriteRequest,
  validateRequestShape,
} from "./security/validation.ts";

function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ ok: false, error }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function readEnvCredentials(env: Record<string, unknown>): ProviderCredentials {
  const str = (k: string): string | undefined => {
    const v = env[k];
    return typeof v === "string" && v.trim().length > 0 ? v.trim() : undefined;
  };
  return {
    tmdbApiKey: str("TMDB_API_KEY"),
    tvdbApiKey: str("TVDB_API_KEY"),
    fanartApiKey: str("FANART_API_KEY"),
    mdblistApiKey: str("MDBLIST_API_KEY"),
  };
}

function stripLeadingToken(pathname: string): {
  readonly token?: string;
  readonly routePath: string;
} {
  const match = /^\/(up1\.[A-Za-z0-9_-]+)(\/(?:poster|artwork|logo|thumbnail))$/.exec(pathname);
  if (match && match[1] && match[2]) {
    return { token: match[1], routePath: match[2] };
  }
  return { routePath: pathname };
}

export async function routeRequest(
  request: Request,
  env: Record<string, unknown>,
  ctx?: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);
  const shapeCheck = validateRequestShape(url);
  if (!shapeCheck.ok) {
    return jsonError(shapeCheck.status, shapeCheck.reason);
  }

  const runtime = normalizeEnvConfig(env);

  if (url.pathname === "/api/health") {
    return handleHealthRequest({ env });
  }

  if (url.pathname === "/api/search") {
    return handleSearchRequest(request, url, { env, fetchFn: fetch });
  }

  if (url.pathname === "/api/diagnostics") {
    const token = extractBearerOrHeaderToken(request);
    if (!(await timingSafeSecretMatch(token, runtime.adminToken))) {
      return jsonError(403, "unauthorized");
    }
    const usage = isolateResourceTracker.snapshot();
    const tier = evaluateQuotaTier(usage, runtime.budgets);
    return new Response(
      JSON.stringify({
        ok: true,
        tier,
        usage,
        budgets: runtime.budgets,
      }),
      {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "private, no-store",
          "x-content-type-options": "nosniff",
        },
      },
    );
  }

  if (url.pathname === "/api/setup") {
    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405, headers: { allow: "POST" } });
    }
    if (!isSameOriginWriteRequest(request, url.origin)) {
      return jsonError(403, "cross_origin_rejected");
    }
    if (env.REQUIRE_SIGNED_PUBLIC_URLS === "true") {
      const setupAdminToken = extractBearerOrHeaderToken(request);
      if (!(await timingSafeSecretMatch(setupAdminToken, runtime.adminToken))) {
        return jsonError(403, "setup_locked");
      }
    }
    if (!runtime.signingSecret) {
      return jsonError(503, "signing_secret_not_configured");
    }
    const bodyText = await request.text();
    if (bodyText.length > 8192) {
      return jsonError(413, "payload_too_large");
    }
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(bodyText) as Record<string, unknown>;
    } catch {
      return jsonError(400, "invalid_json");
    }
    const cleanStr = (k: string): string | undefined => {
      const v = body[k];
      return typeof v === "string" && v.trim().length > 0 && v.trim().length <= 256
        ? v.trim()
        : undefined;
    };

    const sealedToken = await sealTenantConfig(runtime.signingSecret, {
      tmdbApiKey: cleanStr("tmdbApiKey"),
      tvdbApiKey: cleanStr("tvdbApiKey"),
      fanartApiKey: cleanStr("fanartApiKey"),
      mdblistApiKey: cleanStr("mdblistApiKey"),
      queryPreset: cleanStr("queryPreset"),
    });
    const templates = buildIntegrationTemplates(url.origin, { sealedToken });

    return new Response(
      JSON.stringify({
        ok: true,
        templates,
      }),
      {
        status: 201,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "private, no-store",
          "x-content-type-options": "nosniff",
        },
      },
    );
  }

  if (url.pathname === "/poc/render") {
    return handlePocRenderRequest(request, url, env);
  }

  const { token, routePath } = stripLeadingToken(url.pathname);
  const isArtworkRoute =
    routePath === "/poster" ||
    routePath === "/artwork" ||
    routePath === "/logo" ||
    routePath === "/thumbnail";

  if (isArtworkRoute) {
    const limiter = env.PUBLIC_ARTWORK_LIMIT as RateLimit | undefined;
    const clientIp = request.headers.get("cf-connecting-ip") ?? "local";
    if (!(await checkRateLimit(limiter, `art:${clientIp}`))) {
      return new Response(JSON.stringify({ ok: false, error: "rate_limited" }), {
        status: 429,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "private, no-store",
          "retry-after": "60",
        },
      });
    }

    let effectiveUrl = url;
    let credentials = readEnvCredentials(env);
    let tenantScope: string | undefined;

    if (token) {
      if (!runtime.signingSecret) return jsonError(503, "signing_secret_not_configured");
      const unsealed = await unsealTenantConfig(runtime.signingSecret, token);
      if (!unsealed) return jsonError(403, "invalid_token");
      tenantScope = unsealed.tenantDigest;
      credentials = {
        tmdbApiKey: unsealed.config.tmdbApiKey ?? credentials.tmdbApiKey,
        tvdbApiKey: unsealed.config.tvdbApiKey ?? credentials.tvdbApiKey,
        fanartApiKey: unsealed.config.fanartApiKey ?? credentials.fanartApiKey,
        mdblistApiKey: unsealed.config.mdblistApiKey ?? credentials.mdblistApiKey,
      };
      if (unsealed.config.queryPreset) {
        const merged = new URL(url.href);
        const presetParams = new URLSearchParams(unsealed.config.queryPreset);
        for (const [k, v] of presetParams) {
          if (!merged.searchParams.has(k)) merged.searchParams.set(k, v);
        }
        effectiveUrl = merged;
      }
    }

    if (url.searchParams.has("sig")) {
      if (!runtime.signingSecret) return jsonError(403, "invalid_signature");
      const hmacKey = await deriveHmacKey(runtime.signingSecret);
      const verified = await verifyArtworkSignature(hmacKey, url.searchParams, routePath);
      if (!verified) return jsonError(403, "invalid_signature");
    } else if (!token && env.REQUIRE_SIGNED_PUBLIC_URLS === "true") {
      return jsonError(403, "signature_required");
    }

    const shapeParam = effectiveUrl.searchParams.get("shape")?.trim().toLowerCase();
    if (routePath === "/logo" || shapeParam === "logo") {
      return handleLogoRequest(request, effectiveUrl, {
        env,
        fetchFn: fetch,
        credentials,
        crosswalkIndex: DEFAULT_ANIME_CROSSWALK,
        ctx,
        tenantScope,
      });
    }
    if (routePath === "/thumbnail" || shapeParam === "thumbnail" || shapeParam === "episode") {
      return handleThumbnailRequest(request, effectiveUrl, {
        env,
        fetchFn: fetch,
        credentials,
        crosswalkIndex: DEFAULT_ANIME_CROSSWALK,
        ctx,
        tenantScope,
      });
    }
    return handleArtworkRequest(request, effectiveUrl, {
      env,
      fetchFn: fetch,
      credentials,
      crosswalkIndex: DEFAULT_ANIME_CROSSWALK,
      ctx,
      tenantScope,
    });
  }

  const assets = env.ASSETS as Fetcher | undefined;
  if (assets && typeof assets.fetch === "function") {
    const assetRes = await assets.fetch(request);
    if (assetRes.status === 404 && acceptsHtmlErrorPage(request, url)) {
      return htmlErrorPageResponse({
        statusCode: 404,
        title: "Page Not Found",
        message: "The requested route does not exist on this artwork worker.",
        path: url.pathname,
      });
    }
    return assetRes;
  }

  if (/^\/(?:manifest\.json|catalog\/|meta\/|stream\/|subtitles\/)/i.test(url.pathname)) {
    if (acceptsHtmlErrorPage(request, url)) {
      return htmlErrorPageResponse({
        statusCode: 501,
        title: "Resource Not Implemented",
        message:
          "UnifiedPoster is an artwork, logo, and episode thumbnail engine only. Catalogs and playback are handled by UnifiedMeta and stream addons.",
        path: url.pathname,
      });
    }
    return jsonError(501, "not_implemented");
  }

  if (acceptsHtmlErrorPage(request, url)) {
    return htmlErrorPageResponse({
      statusCode: 404,
      title: "Page Not Found",
      message: "The requested route does not exist on this artwork worker.",
      path: url.pathname,
    });
  }

  return jsonError(404, "not_found");
}
