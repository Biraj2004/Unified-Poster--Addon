export type UpstreamFetch = (url: URL, init: RequestInit) => Promise<Response>;

const JSON_CONTENT_TYPE = /^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i;
const SAFE_IMAGE_CONTENT_TYPE = /^image\/(?!svg\+xml\b)[a-z0-9.+-]+(?:\s*;|$)/i;
const CREDENTIAL_PARAM_NAMES = new Set([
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
  "signature",
  "password",
  "authorization",
]);

export const TRUSTED_ARTWORK_HOSTS = new Set<string>([
  "image.tmdb.org",
  "artworks.thetvdb.com",
  "assets.fanart.tv",
  "media.kitsu.app",
  "media.kitsu.io",
  "s4.anilist.co",
  "img.anili.st",
  "cdn.myanimelist.net",
  "images.metahub.space",
  "episodes.metahub.space",
]);

export function redactUrlSecrets(url: URL): string {
  const safePath = url.pathname.replace(/^\/up1\.[A-Za-z0-9_-]+(?=\/|$)/, "/up1.[REDACTED]");
  const safe = new URL(url.origin + safePath);
  for (const [k, v] of url.searchParams) {
    if (CREDENTIAL_PARAM_NAMES.has(k.toLowerCase())) {
      safe.searchParams.set(k, "[REDACTED]");
    } else {
      safe.searchParams.set(k, v);
    }
  }
  return safe.href;
}

export function isPrivateOrReservedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".arpa")
  ) {
    return true;
  }
  // IPv6 literals or bracketed addresses
  if (host.startsWith("[") || host.includes(":")) return true;
  // IPv4 literal check
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return true; // Reject all raw IPv4 literals for external upstream calls.
  }
  return !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(host);
}

export function validateExternalHttpsUrl(
  rawUrl: string,
  allowedHosts?: ReadonlySet<string>,
): URL | undefined {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\s\\]/.test(trimmed)) return undefined;
  const parsed = URL.parse(trimmed);
  if (
    !parsed ||
    parsed.protocol !== "https:" ||
    parsed.port ||
    parsed.username ||
    parsed.password ||
    parsed.hash ||
    isPrivateOrReservedHost(parsed.hostname)
  ) {
    return undefined;
  }
  if (allowedHosts && !allowedHosts.has(parsed.hostname.toLowerCase())) {
    return undefined;
  }
  return parsed;
}

export async function readBoundedBytes(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array | undefined> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    return undefined;
  }
  if (!response.body) return undefined;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return undefined;
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return undefined;
  }
  if (total === 0) return undefined;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export function parseRetryAfterSeconds(header: string | null): number | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.min(300, Math.ceil(numeric));
  }
  const timestamp = Date.parse(trimmed);
  if (Number.isFinite(timestamp)) {
    const delta = Math.ceil((timestamp - Date.now()) / 1000);
    if (delta > 0) return Math.min(300, delta);
  }
  return undefined;
}

export type SafeJsonResult<T> =
  | { readonly ok: true; readonly data: T; readonly headers: Headers }
  | {
      readonly ok: false;
      readonly status: "not_found" | "rate_limited" | "timeout" | "auth_error" | "upstream_error";
      readonly httpStatus?: number;
      readonly retryAfterSec?: number;
    };

export async function fetchBoundedJson<T>(
  fetchFn: UpstreamFetch,
  url: URL,
  options: {
    method?: "GET" | "POST";
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    maxBytes?: number;
    signal?: AbortSignal;
    retries?: number;
  } = {},
): Promise<SafeJsonResult<T>> {
  const maxRetries = options.method === "POST" ? 0 : Math.min(2, Math.max(0, options.retries ?? 0));
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetchBoundedJsonOnce<T>(fetchFn, url, options);
    if (res.ok) return res;
    const transient = res.status === "timeout" || res.status === "upstream_error";
    if (!transient || attempt >= maxRetries || options.signal?.aborted) {
      return res;
    }
    await new Promise((r) => setTimeout(r, 40 * (attempt + 1)));
  }
  return { ok: false, status: "upstream_error" };
}

async function fetchBoundedJsonOnce<T>(
  fetchFn: UpstreamFetch,
  url: URL,
  options: {
    method?: "GET" | "POST";
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    maxBytes?: number;
    signal?: AbortSignal;
  } = {},
): Promise<SafeJsonResult<T>> {
  const timeoutSignal = AbortSignal.timeout(options.timeoutMs ?? 2500);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;

  let res: Response;
  try {
    res = await fetchFn(url, {
      method: options.method ?? "GET",
      headers: {
        accept: "application/json, application/vnd.api+json",
        ...options.headers,
      },
      ...(options.body !== undefined ? { body: options.body } : {}),
      redirect: "manual",
      signal,
    });
  } catch (err) {
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      return { ok: false, status: "timeout" };
    }
    return { ok: false, status: "upstream_error" };
  }

  // Fail closed on redirects (3xx).
  if (res.status >= 300 && res.status < 400) {
    await res.body?.cancel().catch(() => undefined);
    return { ok: false, status: "upstream_error", httpStatus: res.status };
  }
  if (res.status === 404) {
    await res.body?.cancel().catch(() => undefined);
    return { ok: false, status: "not_found", httpStatus: 404 };
  }
  if (res.status === 401 || res.status === 403) {
    await res.body?.cancel().catch(() => undefined);
    return { ok: false, status: "auth_error", httpStatus: res.status };
  }
  if (res.status === 429) {
    const retryAfterSec = parseRetryAfterSeconds(res.headers.get("retry-after"));
    await res.body?.cancel().catch(() => undefined);
    return { ok: false, status: "rate_limited", httpStatus: 429, retryAfterSec };
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return { ok: false, status: "upstream_error", httpStatus: res.status };
  }

  const ct = res.headers.get("content-type")?.trim() ?? "";
  if (ct && !JSON_CONTENT_TYPE.test(ct)) {
    await res.body?.cancel().catch(() => undefined);
    return { ok: false, status: "upstream_error" };
  }

  const bytes = await readBoundedBytes(res, options.maxBytes ?? 1_048_576);
  if (!bytes) return { ok: false, status: "upstream_error" };

  try {
    const data = JSON.parse(new TextDecoder().decode(bytes)) as T;
    return { ok: true, data, headers: res.headers };
  } catch {
    return { ok: false, status: "upstream_error" };
  }
}

export async function fetchBoundedRaster(
  fetchFn: UpstreamFetch,
  url: URL,
  options: { timeoutMs?: number; maxBytes?: number; signal?: AbortSignal } = {},
): Promise<
  | { readonly ok: true; readonly bytes: Uint8Array; readonly contentType: string }
  | { readonly ok: false; readonly reason: "timeout" | "rate_limited" | "not_found" | "invalid_image" | "upstream_error" }
> {
  const timeoutSignal = AbortSignal.timeout(options.timeoutMs ?? 3000);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;

  let res: Response;
  try {
    res = await fetchFn(url, {
      method: "GET",
      headers: { accept: "image/webp,image/png,image/jpeg,image/*;q=0.8" },
      redirect: "manual",
      signal,
    });
  } catch (err) {
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      return { ok: false, reason: "timeout" };
    }
    return { ok: false, reason: "upstream_error" };
  }

  if (res.status === 404) {
    await res.body?.cancel().catch(() => undefined);
    return { ok: false, reason: "not_found" };
  }
  if (res.status === 429) {
    await res.body?.cancel().catch(() => undefined);
    return { ok: false, reason: "rate_limited" };
  }
  if (!res.ok || (res.status >= 300 && res.status < 400)) {
    await res.body?.cancel().catch(() => undefined);
    return { ok: false, reason: "upstream_error" };
  }

  const ct = res.headers.get("content-type")?.trim() ?? "";
  if (!SAFE_IMAGE_CONTENT_TYPE.test(ct)) {
    await res.body?.cancel().catch(() => undefined);
    return { ok: false, reason: "invalid_image" };
  }

  const bytes = await readBoundedBytes(res, options.maxBytes ?? 4 * 1024 * 1024);
  if (!bytes) return { ok: false, reason: "invalid_image" };
  return {
    ok: true,
    bytes,
    contentType: ct.split(";")[0]!.trim().toLowerCase(),
  };
}
