import { fetchBoundedJson, type UpstreamFetch } from "../shared/http.ts";
import type { ProviderResult } from "./types.ts";

const MDBLIST_API_BASE = "https://api.mdblist.com";

export interface MdbListRatingsPayload {
  readonly ratings: Record<string, number>;
  readonly released?: string;
  readonly releasedDigital?: string;
  readonly quotaRemaining?: number;
}

export async function fetchMdbListRatings(
  fetchFn: UpstreamFetch,
  apiKey: string | undefined,
  imdbId: string | undefined,
  mediaType: "movie" | "series",
  signal?: AbortSignal,
): Promise<ProviderResult<MdbListRatingsPayload>> {
  if (!apiKey || !imdbId) return { status: "skipped" };
  const kind = mediaType === "movie" ? "movie" : "show";
  const url = new URL(`${MDBLIST_API_BASE}/imdb/${kind}/${encodeURIComponent(imdbId)}`);
  url.searchParams.set("apikey", apiKey);

  const res = await fetchBoundedJson<{
    released?: string;
    released_digital?: string;
    ratings?: ReadonlyArray<{ source?: string; value?: number | null }>;
  }>(fetchFn, url, { timeoutMs: 1800, signal });

  if (!res.ok) {
    return { status: res.status, retryAfterSec: res.retryAfterSec };
  }

  const ratings: Record<string, number> = {};
  for (const r of res.data.ratings ?? []) {
    if (!r.source || typeof r.value !== "number" || !Number.isFinite(r.value) || r.value <= 0) {
      continue;
    }
    ratings[r.source.toLowerCase()] = r.value;
  }

  const remRaw = res.headers.get("x-ratelimit-remaining");
  const quotaRemaining = remRaw && /^\d+$/.test(remRaw) ? Number(remRaw) : undefined;

  return {
    status: "ok",
    data: {
      ratings,
      released: res.data.released,
      releasedDigital: res.data.released_digital,
      quotaRemaining,
    },
  };
}
