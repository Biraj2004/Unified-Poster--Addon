import type {
  ContentKind,
  MappingCardinality,
  MappingConfidence,
  ProviderNamespace,
  WireMediaType,
} from "./types.ts";

export interface AnimeCrosswalkRecord {
  readonly kitsuId?: number;
  readonly anilistId?: number;
  readonly malId?: number;
  readonly anidbId?: number;
  readonly imdbId?: string;
  readonly tmdbId?: number;
  readonly tmdbSide?: "movie" | "tv";
  readonly tvdbId?: number;
  readonly tvdbSeason?: number;
  readonly tvdbEpisodeOffset?: number;
  readonly tmdbSeason?: number;
  readonly contentKind: ContentKind;
  readonly releaseYear?: number;
  readonly source: string;
}

export interface CrosswalkLookupResult {
  readonly status: "resolved" | "ambiguous" | "missing";
  readonly record?: AnimeCrosswalkRecord;
  readonly candidates: readonly AnimeCrosswalkRecord[];
  readonly cardinality: MappingCardinality;
  readonly confidence: MappingConfidence;
}

export class AnimeCrosswalkIndex {
  private readonly records: readonly AnimeCrosswalkRecord[];
  private readonly byNamespaceKey = new Map<string, AnimeCrosswalkRecord[]>();
  private readonly byTmdb = new Map<string, AnimeCrosswalkRecord[]>();
  private readonly byImdb = new Map<string, AnimeCrosswalkRecord[]>();

  constructor(records: readonly AnimeCrosswalkRecord[]) {
    this.records = records;
    for (const rec of records) {
      if (rec.kitsuId !== undefined) this.addIndex(`kitsu:${rec.kitsuId}`, rec);
      if (rec.anilistId !== undefined) this.addIndex(`anilist:${rec.anilistId}`, rec);
      if (rec.malId !== undefined) this.addIndex(`mal:${rec.malId}`, rec);
      if (rec.anidbId !== undefined) this.addIndex(`anidb:${rec.anidbId}`, rec);
      if (rec.tvdbId !== undefined) {
        const s = rec.tvdbSeason ?? 1;
        this.addIndex(`tvdb:${rec.tvdbId}:${s}`, rec);
        this.addIndex(`tvdb:${rec.tvdbId}`, rec);
      }
      if (rec.tmdbId !== undefined && rec.tmdbSide) {
        const key = `${rec.tmdbSide}:${rec.tmdbId}`;
        const list = this.byTmdb.get(key);
        if (list) list.push(rec);
        else this.byTmdb.set(key, [rec]);
      }
      if (rec.imdbId) {
        const list = this.byImdb.get(rec.imdbId);
        if (list) list.push(rec);
        else this.byImdb.set(rec.imdbId, [rec]);
      }
    }
  }

  private addIndex(key: string, rec: AnimeCrosswalkRecord): void {
    const list = this.byNamespaceKey.get(key);
    if (list) list.push(rec);
    else this.byNamespaceKey.set(key, [rec]);
  }

  lookupByNativeId(
    namespace: ProviderNamespace,
    nativeId: string | number,
    expectedType?: WireMediaType,
    seasonNumber?: number,
  ): CrosswalkLookupResult {
    const key =
      namespace === "tvdb" && seasonNumber !== undefined
        ? `${namespace}:${nativeId}:${seasonNumber}`
        : `${namespace}:${nativeId}`;
    const raw =
      this.byNamespaceKey.get(key) ??
      (namespace === "tvdb" && seasonNumber !== undefined
        ? this.byNamespaceKey.get(`${namespace}:${nativeId}`)
        : undefined) ??
      [];
    const expectedSide = expectedType === "movie" ? "movie" : expectedType === "series" ? "tv" : undefined;
    const filtered = expectedSide
      ? raw.filter((r) => !r.tmdbSide || r.tmdbSide === expectedSide)
      : raw;

    if (filtered.length === 0) {
      return {
        status: "missing",
        candidates: [],
        cardinality: "1:1",
        confidence: "unverified",
      };
    }

    if (filtered.length > 1) {
      // Distinguish distinct targets (ambiguous) vs identical target metadata.
      const distinctTargets = new Set(
        filtered.map((r) => `${r.tmdbSide ?? ""}:${r.tmdbId ?? ""}:${r.tvdbId ?? ""}:${r.tvdbSeason ?? ""}`),
      );
      if (distinctTargets.size > 1) {
        return {
          status: "ambiguous",
          candidates: filtered,
          cardinality: "1:many",
          confidence: "ambiguous",
        };
      }
    }

    const chosen = filtered[0]!;
    const siblingsForTmdb =
      chosen.tmdbId && chosen.tmdbSide
        ? (this.byTmdb.get(`${chosen.tmdbSide}:${chosen.tmdbId}`) ?? []).length
        : 1;

    return {
      status: "resolved",
      record: chosen,
      candidates: filtered,
      cardinality: siblingsForTmdb > 1 ? "many:1" : "1:1",
      confidence: "verified",
    };
  }

  findByTmdb(tmdbId: number, side: "movie" | "tv"): readonly AnimeCrosswalkRecord[] {
    return this.byTmdb.get(`${side}:${tmdbId}`) ?? [];
  }

  findByImdb(imdbId: string, side?: "movie" | "tv"): readonly AnimeCrosswalkRecord[] {
    const matches = this.byImdb.get(imdbId) ?? [];
    return side ? matches.filter((r) => r.tmdbSide === side) : matches;
  }

  size(): number {
    return this.records.length;
  }
}

export const BUILT_IN_ANIME_CROSSWALK_RECORDS: readonly AnimeCrosswalkRecord[] = [
  { kitsuId: 45401, imdbId: "tt15830678", tvdbSeason: 1, contentKind: "anime_series", releaseYear: 2022, source: "builtin-crosswalk" },
  { kitsuId: 244, malId: 269, imdbId: "tt0434665", tmdbId: 30984, tmdbSide: "tv", tvdbId: 74796, tvdbSeason: 1, contentKind: "anime_series", releaseYear: 2004, source: "builtin-crosswalk" },
  { kitsuId: 43078, malId: 41467, anilistId: 116674, imdbId: "tt14986406", tmdbId: 30984, tmdbSide: "tv", tmdbSeason: 2, tvdbId: 74796, tvdbSeason: 17, contentKind: "anime_series", releaseYear: 2022, source: "builtin-crosswalk" },
  { kitsuId: 46903, imdbId: "tt14986406", tmdbId: 30984, tmdbSide: "tv", tvdbId: 74796, tvdbSeason: 17, tvdbEpisodeOffset: 13, contentKind: "anime_series", releaseYear: 2023, source: "builtin-crosswalk" },
  { kitsuId: 13209, malId: 34572, anilistId: 97940, imdbId: "tt7441658", tmdbId: 73223, tmdbSide: "tv", tvdbId: 331753, tvdbSeason: 1, contentKind: "anime_series", releaseYear: 2017, source: "builtin-crosswalk" },
  { kitsuId: 12, imdbId: "tt0388629", tmdbId: 37854, tmdbSide: "tv", tvdbSeason: 1, contentKind: "anime_series", releaseYear: 1999, source: "builtin-crosswalk" },
  { kitsuId: 3492, imdbId: "tt1485763", tmdbSide: "movie", contentKind: "anime_movie", releaseYear: 2009, source: "builtin-crosswalk" },
  { kitsuId: 8718, contentKind: "special", tvdbSeason: 0, releaseYear: 2014, source: "builtin-crosswalk" },
  { kitsuId: 42586, malId: 40456, imdbId: "tt11032374", tmdbId: 635302, tmdbSide: "movie", contentKind: "anime_movie", releaseYear: 2020, source: "builtin-crosswalk" },
  { kitsuId: 45249, malId: 49926, imdbId: "tt9335498", tvdbId: 348545, tvdbSeason: 2, contentKind: "anime_series", releaseYear: 2021, source: "builtin-crosswalk" },
  { kitsuId: 44081, malId: 47778, imdbId: "tt9335498", tvdbId: 348545, tvdbSeason: 3, contentKind: "anime_series", releaseYear: 2021, source: "builtin-crosswalk" },
  { kitsuId: 44212, imdbId: "tt14331144", tmdbId: 810693, tmdbSide: "movie", contentKind: "anime_movie", releaseYear: 2021, source: "builtin-crosswalk" },
  { kitsuId: 42765, imdbId: "tt12343534", tmdbId: 95479, tmdbSide: "tv", tvdbSeason: 1, contentKind: "anime_series", releaseYear: 2020, source: "builtin-crosswalk" },
  { kitsuId: 100, imdbId: "tt0421357", tmdbId: 37863, tmdbSide: "tv", tvdbSeason: 1, contentKind: "anime_series", releaseYear: 2003, source: "builtin-crosswalk" },
  { kitsuId: 3936, imdbId: "tt1355642", tmdbId: 31911, tmdbSide: "tv", tvdbSeason: 1, contentKind: "anime_series", releaseYear: 2009, source: "builtin-crosswalk" },
  { kitsuId: 210, imdbId: "tt0131179", tmdbId: 30983, tmdbSide: "tv", tvdbId: 72454, tvdbSeason: 1, contentKind: "anime_series", releaseYear: 1996, source: "builtin-crosswalk" },
  { imdbId: "tt32820897", tmdbId: 1311031, tmdbSide: "movie", tvdbId: 357928, contentKind: "anime_movie", releaseYear: 2025, source: "builtin-crosswalk" },
];

export const DEFAULT_ANIME_CROSSWALK = new AnimeCrosswalkIndex(BUILT_IN_ANIME_CROSSWALK_RECORDS);
