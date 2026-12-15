import { handleHealthRequest } from "./routes/health.ts";
import { handlePocRenderRequest } from "./routes/poc.ts";

export async function routeRequest(
  request: Request,
  env: Record<string, unknown>,
  _ctx?: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);
  if (url.href.length > 4096) {
    return new Response(JSON.stringify({ ok: false, error: "url_too_long" }), {
      status: 414,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "private, no-store",
      },
    });
  }

  if (url.pathname === "/api/health") {
    return handleHealthRequest({ env });
  }

  if (url.pathname === "/poc/render") {
    return handlePocRenderRequest(request, url, env);
  }

  const assets = env.ASSETS as Fetcher | undefined;
  if (assets && typeof assets.fetch === "function") {
    return assets.fetch(request);
  }

  return new Response(JSON.stringify({ ok: false, error: "not_found" }), {
    status: 404,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });
}
