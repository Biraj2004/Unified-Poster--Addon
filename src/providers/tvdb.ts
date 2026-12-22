import { sha256Hex } from "../render/validate.ts";
import { fetchBoundedJson, type UpstreamFetch } from "../shared/http.ts";
import type { ArtworkCandidate, NormalizedProviderTitleData, ProviderResult } from "./types.ts";

const TVDB_API_BASE = "https://api4.thetvdb.com/v4";
const TVDB_ARTWORK_HOSTS = new Set(["artworks.thetvdb.com"]);

const LANG_2_TO_3: Record<string, string> = {
  en: "eng",
  ja: "jpn",
  ko: "kor",
  zh: "zho",
  hi: "hin",
  bn: "ben",
  ta: "tam",
  te: "tel",
  ml: "mal",
  es: "spa",
  fr: "fra",
  de: "deu",
  it: "ita",
  pt: "por",
};

const LANG_3_TO_2: Record<string, string> = Object.fromEntries(
  Object.entries(LANG_2_TO_3).map(([k, v]) => [v, k]),
);

export function toTvdbLang(iso2: string | undefined): string | undefined {
  if (!iso2) return undefined;
  const base = iso2.trim().toLowerCase().split("-")[0] ?? "";
  return LANG_2_TO_3[base] ?? base;
}

export function fromTvdbLang(code: string | null | undefined): string | null {
  if (!code) return null;
  const norm = code.trim().toLowerCase();
  if (!norm) return null;
  return LANG_3_TO_2[norm] ?? norm;
}

interface TvdbTokenState {
  token: string;
  acquiredAtMs: number;
}

// Per-API-key token cache so tenant credentials never leak across tenants in the same isolate.
const tokenCacheByKeyDigest = new Map<string, TvdbTokenState>();
const loginInflightByKeyDigest = new Map<string, Promise<string | undefined>>();

async function getTvdbToken(
  fetchFn: UpstreamFetch,
  apiKey: string,
  signal?: AbortSignal,
): Promise<{ readonly token: string; readonly keyDigest: string } | undefined> {
  const keyDigest = await sha256Hex(apiKey);
  const cached = tokenCacheByKeyDigest.get(keyDigest);
  if (cached && Date.now() - cached.acquiredAtMs < 20 * 86_400_000) {
    return { token: cached.token, keyDigest };
  }
  const existing = loginInflightByKeyDigest.get(keyDigest);
  if (existing) {
    const token = await existing;
    return token ? { token, keyDigest } : undefined;
  }
  const pending = (async () => {
    const res = await fetchBoundedJson<{ data?: { token?: string } }>(
      fetchFn,
      new URL(`${TVDB_API_BASE}/login`),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ apikey: apiKey }),
        timeoutMs: 2200,
        signal,
      },
    );
    if (!res.ok || !res.data.data?.token) return undefined;
    const entry: TvdbTokenState = { token: res.data.data.token, acquiredAtMs: Date.now() };
    if (tokenCacheByKeyDigest.size > 64) {
      const oldest = tokenCacheByKeyDigest.keys().next().value;
      if (oldest) tokenCacheByKeyDigest.delete(oldest);
    }
    tokenCacheByKeyDigest.set(keyDigest, entry);
    return entry.token;
  })();
  loginInflightByKeyDigest.set(keyDigest, pending);
  try {
    const token = await pending;
    return token ? { token, keyDigest } : undefined;
  } finally {
    loginInflightByKeyDigest.delete(keyDigest);
  }
}

export function __resetTvdbTokenCacheForTest(): void {
  tokenCacheByKeyDigest.clear();
  loginInflightByKeyDigest.clear();
}

interface TvdbArtworkItem {
  readonly image?: string;
  readonly type?: number;
  readonly language?: string | null;
  readonly width?: number;
  readonly height?: number;
  readonly score?: number;
  readonly seasonId?: number;
  readonly includesText?: boolean;
}

interface TvdbSeasonSummary {
  readonly id?: number;
  readonly number?: number;
  readonly type?: { readonly type?: string };
}

function normalizeTvdbImageUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const candidate = raw.startsWith("http") ? raw : `https://artworks.thetvdb.com${raw.startsWith("/") ? "" : "/"}${raw}`;
  const parsed = URL.parse(candidate);
  if (!parsed || parsed.protocol !== "https:" || !TVDB_ARTWORK_HOSTS.has(parsed.hostname)) {
    return undefined;
  }
  return parsed.href;
}

function classifyTvdbArtworkType(
  typeId: number | undefined,
  width: number | undefined,
  height: number | undefined,
): "poster" | "backdrop" | "logo" | undefined {
  // Known TVDB v4 artwork type IDs: 2/7 = series/season poster, 3/15 = background, 23/25 = clearlogo;
  // 14/15 movies poster/background. Fall back to dimensions when type ID varies.
  if (typeId === 23 || typeId === 25) return "logo";
  if (typeId === 2 || typeId === 7 || typeId === 14) return "poster";
  if (typeId === 3 || typeId === 15) return "backdrop";
  if (width && height) {
    const ratio = width / height;
    if (ratio < 0.85) return "poster";
    if (ratio > 1.55) return "backdrop";
  }
  return undefined;
}

export async function findTvdbByImdb(
  fetchFn: UpstreamFetch,
  apiKey: string | undefined,
  imdbId: string,
  expectedType: "movie" | "series",
  signal?: AbortSignal,
): Promise<ProviderResult<{ readonly tvdbId: number; readonly mediaType: "movie" | "series" }>> {
  if (!apiKey) return { status: "skipped" };
  const auth = await getTvdbToken(fetchFn, apiKey, signal);
  if (!auth) return { status: "auth_error" };

  const res = await fetchBoundedJson<{
    data?: ReadonlyArray<{
      readonly series?: { readonly id?: number | string };
      readonly movie?: { readonly id?: number | string };
    }>;
  }>(fetchFn, new URL(`${TVDB_API_BASE}/search/remoteid/${encodeURIComponent(imdbId)}`), {
    headers: { authorization: `Bearer ${auth.token}` },
    timeoutMs: 2000,
    retries: 1,
    signal,
  });
  if (!res.ok) {
    if (res.status === "auth_error") tokenCacheByKeyDigest.delete(auth.keyDigest);
    return { status: res.status, retryAfterSec: res.retryAfterSec };
  }
  const hitRow = res.data.data?.find((item) =>
    expectedType === "movie" ? item.movie?.id : item.series?.id,
  );
  const rawId = expectedType === "movie" ? hitRow?.movie?.id : hitRow?.series?.id;
  const tvdbId = rawId !== undefined ? Number(rawId) : NaN;
  if (!Number.isSafeInteger(tvdbId) || tvdbId <= 0) {
    return { status: "not_found" };
  }
  return { status: "ok", data: { tvdbId, mediaType: expectedType } };
}

interface TvdbEpisodeRecord {
  readonly id?: number;
  readonly image?: string | null;
  readonly seasonNumber?: number;
  readonly number?: number;
  readonly absoluteNumber?: number;
}

async function fetchTvdbEpisodeStill(
  fetchFn: UpstreamFetch,
  token: string,
  tvdbId: number,
  episodeNumber: number,
  seasonNumber: number | undefined,
  skipAbsoluteFallback: boolean,
  signal?: AbortSignal,
): Promise<{ readonly url: string; readonly seasonNumber?: number } | undefined> {
  const queryOrder = async (
    order: "official" | "absolute",
    seasonFilter?: number,
  ): Promise<{ readonly url: string; readonly seasonNumber?: number } | undefined> => {
    const epUrl = new URL(`${TVDB_API_BASE}/series/${tvdbId}/episodes/${order}`);
    epUrl.searchParams.set("page", "0");
    if (seasonFilter !== undefined) {
      epUrl.searchParams.set("season", String(seasonFilter));
    }
    epUrl.searchParams.set("episodeNumber", String(episodeNumber));

    const epRes = await fetchBoundedJson<{
      data?: { readonly episodes?: readonly TvdbEpisodeRecord[] };
    }>(fetchFn, epUrl, {
      headers: { authorization: `Bearer ${token}` },
      timeoutMs: 2000,
      signal,
    });
    if (!epRes.ok || !Array.isArray(epRes.data.data?.episodes)) return undefined;

    for (const ep of epRes.data.data.episodes) {
      const matchesNum =
        order === "absolute"
          ? ep.number === episodeNumber || ep.absoluteNumber === episodeNumber
          : ep.number === episodeNumber &&
            (seasonFilter === undefined || ep.seasonNumber === seasonFilter);
      if (!matchesNum) continue;
      const imgUrl = normalizeTvdbImageUrl(ep.image ?? undefined);
      if (imgUrl) {
        return { url: imgUrl, seasonNumber: ep.seasonNumber ?? seasonFilter };
      }
    }
    return undefined;
  };

  if (seasonNumber !== undefined) {
    const officialHit = await queryOrder("official", seasonNumber);
    if (officialHit) return officialHit;
  }

  if (!skipAbsoluteFallback && (seasonNumber === undefined || seasonNumber === 1)) {
    return queryOrder("absolute");
  }
  return undefined;
}

export async function fetchTvdbArtwork(
  fetchFn: UpstreamFetch,
  apiKey: string | undefined,
  tvdbId: number,
  mediaType: "movie" | "series",
  options: {
    seasonNumber?: number;
    episodeNumber?: number;
    skipAbsoluteFallback?: boolean;
    signal?: AbortSignal;
  } = {},
): Promise<ProviderResult<NormalizedProviderTitleData>> {
  if (!apiKey) return { status: "skipped" };
  const auth = await getTvdbToken(fetchFn, apiKey, options.signal);
  if (!auth) return { status: "auth_error" };

  const endpoint =
    mediaType === "movie"
      ? `${TVDB_API_BASE}/movies/${tvdbId}/extended`
      : `${TVDB_API_BASE}/series/${tvdbId}/extended`;

  const resPromise = fetchBoundedJson<{
    data?: {
      name?: string;
      originalLanguage?: string;
      year?: string;
      artworks?: readonly TvdbArtworkItem[];
      seasons?: readonly TvdbSeasonSummary[];
    };
  }>(fetchFn, new URL(endpoint), {
    headers: { authorization: `Bearer ${auth.token}` },
    timeoutMs: 2600,
    maxBytes: 4_194_304,
    signal: options.signal,
  });

  const epStillPromise =
    mediaType === "series" && options.episodeNumber !== undefined
      ? fetchTvdbEpisodeStill(
          fetchFn,
          auth.token,
          tvdbId,
          options.episodeNumber,
          options.seasonNumber,
          Boolean(options.skipAbsoluteFallback),
          options.signal,
        )
      : Promise.resolve(undefined);

  const [res, epStill] = await Promise.all([resPromise, epStillPromise]);

  if (!res.ok) {
    if (res.status === "auth_error") tokenCacheByKeyDigest.delete(auth.keyDigest);
    return { status: res.status, retryAfterSec: res.retryAfterSec };
  }

  const d = res.data.data;
  if (!d) return { status: "not_found" };

  const seasonIdToNumber = new Map<number, number>();
  for (const s of d.seasons ?? []) {
    if (
      typeof s.id === "number" &&
      typeof s.number === "number" &&
      (!s.type?.type || s.type.type === "official")
    ) {
      seasonIdToNumber.set(s.id, s.number);
    }
  }

  const artworks: ArtworkCandidate[] = [];
  for (const item of d.artworks ?? []) {
    const url = normalizeTvdbImageUrl(item.image);
    if (!url) continue;
    const kind = classifyTvdbArtworkType(item.type, item.width, item.height);
    if (!kind) continue;
    const mappedSeason =
      typeof item.seasonId === "number" ? seasonIdToNumber.get(item.seasonId) : undefined;
    const isSeasonSpecific = mappedSeason !== undefined;
    // Skip artwork explicitly belonging to a DIFFERENT season when a target season is requested.
    if (
      options.seasonNumber !== undefined &&
      isSeasonSpecific &&
      mappedSeason !== options.seasonNumber
    ) {
      continue;
    }

    artworks.push({
      source: "tvdb",
      kind,
      url,
      language: fromTvdbLang(item.language),
      isTextless: item.includesText === false || (!item.language && kind === "backdrop"),
      isSeasonSpecific,
      seasonNumber: mappedSeason,
      width: item.width,
      height: item.height,
      providerScore: item.score,
      titleIdentityVerified: true,
    });
  }

  if (epStill) {
    artworks.push({
      source: "tvdb",
      kind: "thumbnail",
      url: epStill.url,
      language: null,
      isTextless: true,
      isSeasonSpecific: true,
      seasonNumber: epStill.seasonNumber ?? options.seasonNumber,
      titleIdentityVerified: true,
    });
  }

  return {
    status: "ok",
    data: {
      source: "tvdb",
      mediaType,
      title: d.name,
      originalLanguage: fromTvdbLang(d.originalLanguage) ?? undefined,
      releaseYear: d.year && /^\d{4}/.test(d.year) ? Number(d.year.slice(0, 4)) : undefined,
      tvdbId,
      artworks,
    },
  };
}
