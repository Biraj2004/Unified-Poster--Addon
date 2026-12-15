export const MAX_URL_LENGTH = 4096;
export const MAX_QUERY_PARAMS = 48;
export const MAX_PARAM_VALUE_LENGTH = 1024;

export function validateRequestShape(url: URL): { readonly ok: true } | { readonly ok: false; readonly reason: string; readonly status: number } {
  if (url.href.length > MAX_URL_LENGTH) {
    return { ok: false, reason: "url_too_long", status: 414 };
  }
  let count = 0;
  for (const [, val] of url.searchParams) {
    count += 1;
    if (count > MAX_QUERY_PARAMS) {
      return { ok: false, reason: "too_many_query_params", status: 400 };
    }
    if (val.length > MAX_PARAM_VALUE_LENGTH) {
      return { ok: false, reason: "query_param_too_long", status: 400 };
    }
  }
  return { ok: true };
}

export function isSameOriginWriteRequest(request: Request, selfOrigin: string): boolean {
  const origin = request.headers.get("origin");
  if (origin && origin !== selfOrigin) return false;
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return false;
  return Boolean(origin || fetchSite === "same-origin");
}

export async function checkRateLimit(
  limiter: RateLimit | undefined,
  key: string,
): Promise<boolean> {
  if (!limiter || typeof limiter.limit !== "function") return true;
  try {
    const res = await limiter.limit({ key });
    return res.success;
  } catch {
    return true;
  }
}
