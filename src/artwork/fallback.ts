import { TRUSTED_ARTWORK_HOSTS, validateExternalHttpsUrl } from "../shared/http.ts";

export interface FallbackDecision {
  readonly type: "redirect" | "error";
  readonly location?: string;
  readonly status: number;
  readonly cacheControl: string;
  readonly reason: string;
}

export function selectSafeFallback(options: {
  readonly trustedFallbackUrl?: string | null;
  readonly selfOrigin: string;
  readonly allowedHosts?: ReadonlySet<string>;
  readonly permanent: boolean;
  readonly reason: string;
}): FallbackDecision {
  if (options.trustedFallbackUrl) {
    const allowed = options.allowedHosts ?? TRUSTED_ARTWORK_HOSTS;
    const parsed = validateExternalHttpsUrl(options.trustedFallbackUrl, allowed);
    if (parsed && parsed.origin !== options.selfOrigin) {
      return {
        type: "redirect",
        location: parsed.href,
        status: 302,
        cacheControl: options.permanent ? "public, max-age=300, stale-while-revalidate=300" : "private, no-store",
        reason: options.reason,
      };
    }
  }

  return {
    type: "error",
    status: options.permanent ? 404 : 503,
    cacheControl: options.permanent ? "public, max-age=60, stale-while-revalidate=60" : "private, no-store",
    reason: options.reason,
  };
}
