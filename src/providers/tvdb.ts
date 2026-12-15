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

let cachedToken: TvdbTokenState | undefined;
let loginInflight: Promise<string | undefined> | undefined;

async function getTvdbToken(
  fetchFn: UpstreamFetch,
  apiKey: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  if (cachedToken && Date.now() - cachedToken.acquiredAtMs < 20 * 86_400_000) {
    return cachedToken.token;
  }
  if (loginInflight) return loginInflight;
  loginInflight = (async () => {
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
    cachedToken = { token: res.data.data.token, acquiredAtMs: Date.now() };
    return cachedToken.token;
  })();
  try {
    return await loginInflight;
  } finally {
    loginInflight = undefined;
  }
}

export function __resetTvdbTokenCacheForTest(): void {
  cachedToken = undefined;
  loginInflight = undefined;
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

export async function fetchTvdbArtwork(
  fetchFn: UpstreamFetch,
  apiKey: string | undefined,
  tvdbId: number,
  mediaType: "movie" | "series",
  options: { seasonNumber?: number; signal?: AbortSignal } = {},
): Promise<ProviderResult<NormalizedProviderTitleData>> {
  if (!apiKey) return { status: "skipped" };
  const token = await getTvdbToken(fetchFn, apiKey, options.signal);
  if (!token) return { status: "auth_error" };

  const endpoint =
    mediaType === "movie"
      ? `${TVDB_API_BASE}/movies/${tvdbId}/extended`
      : `${TVDB_API_BASE}/series/${tvdbId}/extended`;

  const res = await fetchBoundedJson<{
    data?: {
      name?: string;
      originalLanguage?: string;
      year?: string;
      artworks?: readonly TvdbArtworkItem[];
      seasons?: readonly TvdbSeasonSummary[];
    };
  }>(fetchFn, new URL(endpoint), {
    headers: { authorization: `Bearer ${token}` },
    timeoutMs: 2600,
    signal: options.signal,
  });

  if (!res.ok) {
    if (res.status === "auth_error") cachedToken = undefined;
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
