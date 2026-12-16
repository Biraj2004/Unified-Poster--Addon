import { extractBearerOrHeaderToken, timingSafeSecretMatch } from "../security/auth.ts";
import { checkRateLimit } from "../security/validation.ts";
import { fetchBoundedJson, type UpstreamFetch } from "../shared/http.ts";

export interface SearchResultItem {
  readonly id: string;
  readonly tmdbId?: number;
  readonly imdbId?: string;
  readonly kitsuId?: number;
  readonly mediaType: "movie" | "series";
  readonly isAnime: boolean;
  readonly badgeLabel: string;
  readonly title: string;
  readonly year?: string;
  readonly thumbUrl?: string;
}

interface TmdbMultiResult {
  readonly results?: ReadonlyArray<{
    readonly id?: number;
    readonly media_type?: string;
    readonly title?: string;
    readonly name?: string;
    readonly release_date?: string;
    readonly first_air_date?: string;
    readonly poster_path?: string | null;
    readonly genre_ids?: readonly number[];
  }>;
}

interface KitsuSearchResponse {
  readonly data?: ReadonlyArray<{
    readonly id?: string;
    readonly attributes?: {
      readonly canonicalTitle?: string;
      readonly subtype?: string;
      readonly startDate?: string;
      readonly posterImage?: { readonly small?: string; readonly medium?: string };
    };
  }>;
}

interface CinemetaSearchResponse {
  readonly metas?: ReadonlyArray<{
    readonly id?: string;
    readonly name?: string;
    readonly releaseInfo?: string;
    readonly poster?: string;
  }>;
}

function corsSearchHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "Content-Type, x-tmdb-key, x-admin-token",
    "x-content-type-options": "nosniff",
    ...extra,
  };
}

export async function handleSearchRequest(
  request: Request,
  url: URL,
  deps: {
    readonly env: Record<string, unknown>;
    readonly fetchFn: UpstreamFetch;
  },
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsSearchHeaders({ "cache-control": "public, max-age=86400" }) });
  }
  if (request.method !== "GET") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: corsSearchHeaders({ allow: "GET, OPTIONS", "cache-control": "private, no-store" }),
    });
  }

  const limiter = deps.env.PUBLIC_ARTWORK_LIMIT as RateLimit | undefined;
  const clientIp = request.headers.get("cf-connecting-ip") ?? "local";
  if (!(await checkRateLimit(limiter, `search:${clientIp}`))) {
    return new Response(JSON.stringify({ ok: false, error: "rate_limited" }), {
      status: 429,
      headers: corsSearchHeaders({ "content-type": "application/json; charset=utf-8", "retry-after": "60" }),
    });
  }

  const rawQuery = (url.searchParams.get("q") ?? "").trim();
  const hasControlChar = [...rawQuery].some((ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127;
  });
  if (!rawQuery || rawQuery.length > 80 || hasControlChar) {
    return new Response(JSON.stringify({ ok: false, error: "invalid_query" }), {
      status: 400,
      headers: corsSearchHeaders({ "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" }),
    });
  }

  const headerTmdbKey = request.headers.get("x-tmdb-key")?.trim();
  const envTmdbKey = typeof deps.env.TMDB_API_KEY === "string" ? deps.env.TMDB_API_KEY.trim() : "";
  if (deps.env.REQUIRE_SIGNED_PUBLIC_URLS === "true" && !headerTmdbKey) {
    const adminToken = typeof deps.env.ADMIN_TOKEN === "string" ? deps.env.ADMIN_TOKEN.trim() : undefined;
    const providedAdmin = extractBearerOrHeaderToken(request);
    if (!(await timingSafeSecretMatch(providedAdmin, adminToken))) {
      return new Response(JSON.stringify({ ok: false, error: "search_locked" }), {
        status: 403,
        headers: corsSearchHeaders({ "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" }),
      });
    }
  }
  const tmdbKey = headerTmdbKey || envTmdbKey;

  const signal = AbortSignal.timeout(3_400);
  const primaryItems: SearchResultItem[] = [];
  const kitsuItems: SearchResultItem[] = [];
  const tasks: Array<Promise<void>> = [];

  if (tmdbKey) {
    const tmdbUrl = new URL("https://api.themoviedb.org/3/search/multi");
    tmdbUrl.searchParams.set("query", rawQuery);
    tmdbUrl.searchParams.set("api_key", tmdbKey);
    tmdbUrl.searchParams.set("include_adult", "false");

    tasks.push(
      fetchBoundedJson<TmdbMultiResult>(deps.fetchFn, tmdbUrl, { timeoutMs: 2500, signal }).then((res) => {
        if (!res.ok || !Array.isArray(res.data.results)) return;
        for (const row of res.data.results) {
          if (!row.id || (row.media_type !== "movie" && row.media_type !== "tv")) continue;
          const mediaType = row.media_type === "movie" ? "movie" : "series";
          const title = (row.title ?? row.name ?? "").trim();
          if (!title) continue;
          const date = row.release_date ?? row.first_air_date ?? "";
          const isAnime = Array.isArray(row.genre_ids) && row.genre_ids.includes(16);
          primaryItems.push({
            id: `tmdb:${row.id}`,
            tmdbId: row.id,
            mediaType,
            isAnime,
            badgeLabel: isAnime ? "ANIME" : mediaType === "movie" ? "MOVIE" : "TV",
            title,
            year: date ? date.slice(0, 4) : undefined,
            thumbUrl: row.poster_path ? `https://image.tmdb.org/t/p/w185${row.poster_path}` : undefined,
          });
          if (primaryItems.length >= 6) break;
        }
      }),
    );
  } else {
    for (const kind of ["movie", "series"] as const) {
      const cineUrl = new URL(
        `https://v3-cinemeta.strem.io/catalog/${kind}/top/search=${encodeURIComponent(rawQuery)}.json`,
      );
      tasks.push(
        fetchBoundedJson<CinemetaSearchResponse>(deps.fetchFn, cineUrl, { timeoutMs: 2400, signal }).then((res) => {
          if (!res.ok || !Array.isArray(res.data.metas)) return;
          for (const m of res.data.metas.slice(0, 3)) {
            if (!m.id || !m.name) continue;
            primaryItems.push({
              id: m.id,
              imdbId: /^tt\d+$/.test(m.id) ? m.id : undefined,
              mediaType: kind,
              isAnime: false,
              badgeLabel: kind === "movie" ? "MOVIE" : "TV",
              title: m.name,
              year: m.releaseInfo?.slice(0, 4),
              thumbUrl: m.poster && m.poster.startsWith("https://") ? m.poster : undefined,
            });
          }
        }),
      );
    }
  }

  // Always include native Kitsu anime search (handles season/OVA splits omitted by TMDB/Cinemeta).
  const kitsuUrl = new URL("https://kitsu.io/api/edge/anime");
  kitsuUrl.searchParams.set("filter[text]", rawQuery);
  kitsuUrl.searchParams.set("page[limit]", "4");
  tasks.push(
    fetchBoundedJson<KitsuSearchResponse>(deps.fetchFn, kitsuUrl, {
      timeoutMs: 2500,
      headers: { accept: "application/vnd.api+json" },
      signal,
    }).then((res) => {
      if (!res.ok || !Array.isArray(res.data.data)) return;
      for (const entry of res.data.data) {
        const kitsuId = entry.id ? Number(entry.id) : NaN;
        const attrs = entry.attributes;
        if (!Number.isSafeInteger(kitsuId) || !attrs?.canonicalTitle) continue;
        const subtype = (attrs.subtype ?? "TV").toUpperCase();
        const mediaType = subtype === "MOVIE" ? "movie" : "series";
        const thumb = attrs.posterImage?.small ?? attrs.posterImage?.medium;
        kitsuItems.push({
          id: `kitsu:${kitsuId}`,
          kitsuId,
          mediaType,
          isAnime: true,
          badgeLabel: `KITSU · ${subtype}`,
          title: attrs.canonicalTitle,
          year: attrs.startDate?.slice(0, 4),
          thumbUrl: thumb && thumb.startsWith("https://") ? thumb : undefined,
        });
      }
    }),
  );

  await Promise.allSettled(tasks);

  // Deterministic relevance merge: exact title hits first, keeping TMDB/Cinemeta ordered ahead of fuzzy Kitsu hits.
  const normQuery = rawQuery.toLowerCase();
  const titleRank = (item: SearchResultItem, isPrimary: boolean): number => {
    const t = item.title.trim().toLowerCase();
    if (t === normQuery) return isPrimary ? 0 : 1;
    if (t.startsWith(normQuery)) return isPrimary ? 2 : 3;
    return isPrimary ? 4 : 5;
  };
  const items = [
    ...primaryItems.map((item, idx) => ({ item, rank: titleRank(item, true), idx })),
    ...kitsuItems.map((item, idx) => ({ item, rank: titleRank(item, false), idx: idx + 100 })),
  ]
    .sort((a, b) => a.rank - b.rank || a.idx - b.idx)
    .map((entry) => entry.item);

  return new Response(
    JSON.stringify({
      ok: true,
      mode: tmdbKey ? "tmdb+kitsu" : "cinemeta+kitsu",
      results: items.slice(0, 10),
    }),
    {
      status: 200,
      headers: corsSearchHeaders({
        "content-type": "application/json; charset=utf-8",
        "cache-control": "private, max-age=120",
      }),
    },
  );
}
