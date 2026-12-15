import { fetchBoundedJson, type UpstreamFetch } from "../shared/http.ts";
import type { ArtworkCandidate, NormalizedProviderTitleData, ProviderResult } from "./types.ts";

const FANART_API_BASE = "https://webservice.fanart.tv/v3";

interface FanartAsset {
  readonly url?: string;
  readonly lang?: string;
  readonly likes?: string | number;
}

interface FanartResponse {
  readonly hdmovielogo?: readonly FanartAsset[];
  readonly movielogo?: readonly FanartAsset[];
  readonly movieposter?: readonly FanartAsset[];
  readonly moviebackground?: readonly FanartAsset[];
  readonly hdtvlogo?: readonly FanartAsset[];
  readonly clearlogo?: readonly FanartAsset[];
  readonly tvposter?: readonly FanartAsset[];
  readonly showbackground?: readonly FanartAsset[];
  readonly tvthumb?: readonly FanartAsset[];
}

function mapFanartAssets(
  items: readonly FanartAsset[] | undefined,
  kind: "poster" | "backdrop" | "logo" | "landscape",
): ArtworkCandidate[] {
  if (!items) return [];
  const out: ArtworkCandidate[] = [];
  for (const item of items) {
    if (!item.url) continue;
    const parsed = URL.parse(item.url.replace(/^http:\/\//, "https://"));
    if (!parsed || parsed.protocol !== "https:") continue;
    const lang = item.lang && item.lang !== "00" ? item.lang.toLowerCase() : null;
    const likes = Number(item.likes ?? 0);
    out.push({
      source: "fanart",
      kind,
      url: parsed.href,
      language: lang,
      isTextless: lang === null && kind !== "logo",
      providerScore: Number.isFinite(likes) ? likes : 0,
      titleIdentityVerified: true,
    });
  }
  return out;
}

export async function fetchFanartArtwork(
  fetchFn: UpstreamFetch,
  apiKey: string | undefined,
  id: string | number,
  mediaType: "movie" | "series",
  signal?: AbortSignal,
): Promise<ProviderResult<NormalizedProviderTitleData>> {
  if (!apiKey) return { status: "skipped" };
  const route = mediaType === "movie" ? "movies" : "tv";
  const url = new URL(`${FANART_API_BASE}/${route}/${encodeURIComponent(String(id))}`);
  url.searchParams.set("api_key", apiKey);

  const res = await fetchBoundedJson<FanartResponse>(fetchFn, url, {
    timeoutMs: 2400,
    signal,
  });
  if (!res.ok) {
    return { status: res.status, retryAfterSec: res.retryAfterSec };
  }

  const d = res.data;
  const artworks: ArtworkCandidate[] =
    mediaType === "movie"
      ? [
          ...mapFanartAssets(d.hdmovielogo, "logo"),
          ...mapFanartAssets(d.movielogo, "logo"),
          ...mapFanartAssets(d.movieposter, "poster"),
          ...mapFanartAssets(d.moviebackground, "backdrop"),
        ]
      : [
          ...mapFanartAssets(d.hdtvlogo, "logo"),
          ...mapFanartAssets(d.clearlogo, "logo"),
          ...mapFanartAssets(d.tvposter, "poster"),
          ...mapFanartAssets(d.showbackground, "backdrop"),
          ...mapFanartAssets(d.tvthumb, "landscape"),
        ];

  return {
    status: "ok",
    data: {
      source: "fanart",
      mediaType,
      artworks,
    },
  };
}
