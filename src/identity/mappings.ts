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
  ): CrosswalkLookupResult {
    const key = `${namespace}:${nativeId}`;
    const raw = this.byNamespaceKey.get(key) ?? [];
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
