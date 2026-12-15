import type {
  CanonicalContentIdentity,
  ContentKind,
  EpisodeCoordinates,
  ExternalIdSet,
  ProviderNamespace,
  RawIdentityInput,
  WireMediaType,
} from "./types.ts";

const IMDB_PATTERN = /^tt([0-9]{1,12})$/;
const POSITIVE_INT_PATTERN = /^([1-9][0-9]{0,11})$/;
const PREFIXED_ID_PATTERN = /^(tmdb|tvdb|kitsu|anilist|mal|anidb):([1-9][0-9]{0,11})(?::(\d{1,4})(?::(\d{1,5}))?)?$/i;
const IMDB_EPISODE_PATTERN = /^(tt[0-9]{1,12}):(\d{1,4}):(\d{1,5})$/;
const WRAPPED_IMDB_PATTERN = /(?:^|[:_])(tt[0-9]{1,12})(?:[:_]|$)/;
const WRAPPED_TMDB_PATTERN = /(?:^|_)tmdb:([1-9][0-9]{0,11})(?:_|$)/;

const PLACEHOLDER_LITERAL_PATTERN = /^\{[a-z0-9_?|]+\}$/i;

function cleanRawToken(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed || PLACEHOLDER_LITERAL_PATTERN.test(trimmed)) return undefined;
  return trimmed;
}

export function parsePositiveInt(value: string | number | null | undefined): number | undefined {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : undefined;
  }
  const cleaned = cleanRawToken(value);
  if (!cleaned || !POSITIVE_INT_PATTERN.test(cleaned)) return undefined;
  const num = Number(cleaned);
  return Number.isSafeInteger(num) && num > 0 ? num : undefined;
}

export function parseImdbId(value: string | null | undefined): string | undefined {
  const cleaned = cleanRawToken(value);
  if (!cleaned) return undefined;
  const match = IMDB_PATTERN.exec(cleaned);
  return match ? cleaned : undefined;
}

export function normalizeWireType(rawType: string | null | undefined): WireMediaType | undefined {
  const t = cleanRawToken(rawType)?.toLowerCase();
  if (t === "movie") return "movie";
  if (t === "series" || t === "tv" || t === "anime") return "series";
  return undefined;
}

export interface ParsedTokenResult {
  readonly namespace: ProviderNamespace;
  readonly nativeId: string;
  readonly seasonNumber?: number;
  readonly episodeNumber?: number;
}

export function parseNamespacedId(rawId: string | null | undefined): ParsedTokenResult | undefined {
  const cleaned = cleanRawToken(rawId);
  if (!cleaned) return undefined;

  if (IMDB_PATTERN.test(cleaned)) {
    return { namespace: "imdb", nativeId: cleaned };
  }

  const imdbEp = IMDB_EPISODE_PATTERN.exec(cleaned);
  if (imdbEp && imdbEp[1]) {
    return {
      namespace: "imdb",
      nativeId: imdbEp[1],
      seasonNumber: Number(imdbEp[2]),
      episodeNumber: Number(imdbEp[3]),
    };
  }

  const prefixed = PREFIXED_ID_PATTERN.exec(cleaned);
  if (prefixed && prefixed[1] && prefixed[2]) {
    const ns = prefixed[1].toLowerCase() as ProviderNamespace;
    const p3 = prefixed[3] !== undefined ? Number(prefixed[3]) : undefined;
    const p4 = prefixed[4] !== undefined ? Number(prefixed[4]) : undefined;
    // Kitsu / AniList episode IDs use `kitsu:244:64` (2-segment -> episodeNumber)
    // while season-aware IDs may use `ns:id:season:episode`.
    if ((ns === "kitsu" || ns === "anilist" || ns === "mal" || ns === "anidb") && p3 !== undefined && p4 === undefined) {
      return { namespace: ns, nativeId: prefixed[2], episodeNumber: p3 };
    }
    return {
      namespace: ns,
      nativeId: prefixed[2],
      seasonNumber: p3,
      episodeNumber: p4,
    };
  }

  // Unwrap AIOMetadata Up Next / Resume / Unwatched wrappers safely when unambiguous.
  const wrappedImdb = WRAPPED_IMDB_PATTERN.exec(cleaned);
  if (wrappedImdb && wrappedImdb[1]) {
    return { namespace: "imdb", nativeId: wrappedImdb[1] };
  }
  const wrappedTmdb = WRAPPED_TMDB_PATTERN.exec(cleaned);
  if (wrappedTmdb && wrappedTmdb[1]) {
    return { namespace: "tmdb", nativeId: wrappedTmdb[1] };
  }

  // Reject bare numeric strings without namespace: never guess whether "123" is TMDB vs TVDB vs Kitsu.
  return undefined;
}

function deriveContentKind(
  contentType: WireMediaType,
  isAnime: boolean,
  rawType: string | null | undefined,
): ContentKind {
  const lower = rawType?.trim().toLowerCase();
  if (lower === "ova") return "ova";
  if (lower === "ona") return "ona";
  if (lower === "special") return "special";
  if (lower === "compilation") return "compilation";
  if (isAnime) return contentType === "movie" ? "anime_movie" : "anime_series";
  return contentType;
}

export function resolveBaseIdentity(input: RawIdentityInput): CanonicalContentIdentity | undefined {
  const contentType = normalizeWireType(input.type);
  if (!contentType) return undefined;

  const parsedPrimary = parseNamespacedId(input.id);

  const explicitImdb = parseImdbId(input.imdbId);
  const explicitTmdb = parsePositiveInt(input.tmdbId);
  const explicitTvdb = parsePositiveInt(input.tvdbId);
  const explicitKitsu = parsePositiveInt(input.kitsuId);
  const explicitAnilist = parsePositiveInt(input.anilistId);
  const explicitMal = parsePositiveInt(input.malId);
  const explicitAnidb = parsePositiveInt(input.anidbId);

  let nativeNamespace: ProviderNamespace | undefined = parsedPrimary?.namespace;
  let nativeId: string | undefined = parsedPrimary?.nativeId;

  if (!nativeNamespace || !nativeId) {
    if (explicitKitsu !== undefined) {
      nativeNamespace = "kitsu";
      nativeId = String(explicitKitsu);
    } else if (explicitAnilist !== undefined) {
      nativeNamespace = "anilist";
      nativeId = String(explicitAnilist);
    } else if (explicitMal !== undefined) {
      nativeNamespace = "mal";
      nativeId = String(explicitMal);
    } else if (explicitAnidb !== undefined) {
      nativeNamespace = "anidb";
      nativeId = String(explicitAnidb);
    } else if (explicitTvdb !== undefined) {
      nativeNamespace = "tvdb";
      nativeId = String(explicitTvdb);
    } else if (explicitTmdb !== undefined) {
      nativeNamespace = "tmdb";
      nativeId = String(explicitTmdb);
    } else if (explicitImdb !== undefined) {
      nativeNamespace = "imdb";
      nativeId = explicitImdb;
    }
  }

  if (!nativeNamespace || !nativeId) return undefined;

  const isAnime =
    Boolean(input.isAnimeHint) ||
    input.type?.trim().toLowerCase() === "anime" ||
    nativeNamespace === "kitsu" ||
    nativeNamespace === "anilist" ||
    nativeNamespace === "mal" ||
    nativeNamespace === "anidb" ||
    explicitKitsu !== undefined ||
    explicitAnilist !== undefined ||
    explicitMal !== undefined ||
    explicitAnidb !== undefined;

  const seasonNumber = input.season ?? parsedPrimary?.seasonNumber;
  const episodeNumber = input.episode ?? parsedPrimary?.episodeNumber;

  const externalIds: ExternalIdSet = {
    ...(explicitImdb ?? (nativeNamespace === "imdb" ? nativeId : undefined)
      ? { imdbId: explicitImdb ?? (nativeNamespace === "imdb" ? nativeId : undefined) }
      : {}),
    ...(contentType === "movie" && (explicitTmdb ?? (nativeNamespace === "tmdb" ? Number(nativeId) : undefined))
      ? { tmdbMovieId: explicitTmdb ?? Number(nativeId) }
      : {}),
    ...(contentType === "series" && (explicitTmdb ?? (nativeNamespace === "tmdb" ? Number(nativeId) : undefined))
      ? { tmdbTvId: explicitTmdb ?? Number(nativeId) }
      : {}),
    ...(contentType === "series" && (explicitTvdb ?? (nativeNamespace === "tvdb" ? Number(nativeId) : undefined))
      ? { tvdbSeriesId: explicitTvdb ?? Number(nativeId) }
      : {}),
    ...(contentType === "movie" && (explicitTvdb ?? (nativeNamespace === "tvdb" ? Number(nativeId) : undefined))
      ? { tvdbMovieId: explicitTvdb ?? Number(nativeId) }
      : {}),
    ...(explicitKitsu ?? (nativeNamespace === "kitsu" ? Number(nativeId) : undefined)
      ? { kitsuId: explicitKitsu ?? Number(nativeId) }
      : {}),
    ...(explicitAnilist ?? (nativeNamespace === "anilist" ? Number(nativeId) : undefined)
      ? { anilistId: explicitAnilist ?? Number(nativeId) }
      : {}),
    ...(explicitMal ?? (nativeNamespace === "mal" ? Number(nativeId) : undefined)
      ? { malId: explicitMal ?? Number(nativeId) }
      : {}),
    ...(explicitAnidb ?? (nativeNamespace === "anidb" ? Number(nativeId) : undefined)
      ? { anidbId: explicitAnidb ?? Number(nativeId) }
      : {}),
  };

  const episode: EpisodeCoordinates | undefined =
    episodeNumber !== undefined
      ? {
          nativeEpisodeId: cleanRawToken(input.id) ?? `${nativeNamespace}:${nativeId}:${episodeNumber}`,
          seasonNumber,
          episodeNumber,
        }
      : undefined;

  const contentKind = deriveContentKind(contentType, isAnime, input.type);
  const seasonSuffix = seasonNumber !== undefined ? `:s${seasonNumber}` : "";
  const episodeSuffix = episodeNumber !== undefined ? `:e${episodeNumber}` : "";
  const titleKey = `${contentType}:${nativeNamespace}:${nativeId}${seasonSuffix}${episodeSuffix}`;

  return {
    nativeNamespace,
    nativeId,
    rawRequestId: cleanRawToken(input.id) ?? `${nativeNamespace}:${nativeId}`,
    contentType,
    contentKind,
    isAnime,
    titleKey,
    seasonNumber,
    episode,
    originalLanguage: cleanRawToken(input.originalLanguage)?.toLowerCase(),
    releaseYear: input.releaseYear ?? undefined,
    releaseDate: cleanRawToken(input.releaseDate),
    externalIds,
    confidence: "exact",
    provenance: [
      {
        source: "request",
        cardinality: "1:1",
        confidence: "exact",
      },
    ],
  };
}
