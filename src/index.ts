import { WorkerEntrypoint } from "cloudflare:workers";
import { routeRequest } from "./app.ts";

const CACHEABLE_PATHS = new Set(["/poster", "/artwork", "/logo", "/thumbnail"]);
const CREDENTIAL_QUERY_KEYS = new Set([
  "api_key",
  "apikey",
  "tmdb_key",
  "mdblist_key",
  "tvdb_key",
  "fanart_key",
  "access_token",
  "token",
  "key",
  "secret",
  "sig",
]);

function canUseSharedCacheTier(request: Request, url: URL): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  if (!CACHEABLE_PATHS.has(url.pathname)) return false;
  if (request.headers.has("authorization") || request.headers.has("cookie")) return false;
  for (const [k] of url.searchParams) {
    if (CREDENTIAL_QUERY_KEYS.has(k.toLowerCase())) return false;
  }
  return true;
}

function buildCanonicalTierRequest(request: Request, url: URL): Request {
  const entries = [...url.searchParams.entries()].sort(([a], [b]) => a.localeCompare(b));
  const canonicalUrl = new URL(url.origin + url.pathname);
  for (const [k, v] of entries) {
    canonicalUrl.searchParams.append(k, v);
  }
  return new Request(canonicalUrl.href, request);
}

export class ArtworkCacheTier extends WorkerEntrypoint<Env> {
  override async fetch(request: Request): Promise<Response> {
    return routeRequest(request, this.env as unknown as Record<string, unknown>, this.ctx);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const exportsObj = (ctx as ExecutionContext & {
      exports?: { ArtworkCacheTier?: Fetcher };
    }).exports;

    // Public shareable artwork uses the Worker cache entrypoint with canonicalized query order.
    // Tokenized /up1.* and signed/credentialed requests stay isolated in the direct handler.
    if (exportsObj?.ArtworkCacheTier && canUseSharedCacheTier(request, url)) {
      return exportsObj.ArtworkCacheTier.fetch(buildCanonicalTierRequest(request, url));
    }

    return routeRequest(request, env as unknown as Record<string, unknown>, ctx);
  },
} satisfies ExportedHandler<Env>;
