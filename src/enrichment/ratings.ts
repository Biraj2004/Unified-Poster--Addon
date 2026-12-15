export type RatingSourceId =
  | "imdb"
  | "letterboxd"
  | "trakt"
  | "tomatoes"
  | "popcorn"
  | "metacritic"
  | "metacriticuser"
  | "tmdb"
  | "myanimelist"
  | "anilist"
  | "kitsu";

const SOURCE_ALIASES: Record<string, RatingSourceId> = {
  imdb: "imdb",
  im: "imdb",
  letterboxd: "letterboxd",
  lb: "letterboxd",
  trakt: "trakt",
  tk: "trakt",
  tomatoes: "tomatoes",
  rt: "tomatoes",
  popcorn: "popcorn",
  pc: "popcorn",
  metacritic: "metacritic",
  mc: "metacritic",
  metacriticuser: "metacriticuser",
  tmdb: "tmdb",
  tm: "tmdb",
  myanimelist: "myanimelist",
  mal: "myanimelist",
  anilist: "anilist",
  al: "anilist",
  kitsu: "kitsu",
  kt: "kitsu",
};

export function normalizeScoreTo100(source: RatingSourceId, rawValue: number): number | undefined {
  if (!Number.isFinite(rawValue) || rawValue <= 0) return undefined;
  let normalized: number;
  switch (source) {
    case "imdb":
    case "metacriticuser":
    case "myanimelist":
      normalized = (rawValue / 10) * 100;
      break;
    case "letterboxd":
      normalized = (rawValue / 5) * 100;
      break;
    case "tmdb":
      // TMDB native API returns 0–10 while MDBList returns 0–100.
      normalized = rawValue <= 10 ? rawValue * 10 : rawValue;
      break;
    default:
      normalized = rawValue;
      break;
  }
  return Math.max(0, Math.min(100, normalized));
}

export function parseWeightSpec(spec: string | null | undefined): Record<string, number> {
  if (!spec) return {};
  const weights: Record<string, number> = {};
  for (const part of spec.split(",")) {
    const [rawKey, rawVal] = part.split(":");
    if (!rawKey || !rawVal) continue;
    const canonical = SOURCE_ALIASES[rawKey.trim().toLowerCase()];
    const weight = Number(rawVal.trim());
    if (!canonical || !Number.isFinite(weight) || weight < 0) continue;
    weights[canonical] = weight;
  }
  return weights;
}

export interface WeightedRatingResult {
  readonly score100: number;
  readonly score10: string;
  readonly primarySource: string;
  readonly usedSources: readonly string[];
}

export function computeWeightedRating(
  rawRatings: Record<string, number>,
  weights: Record<string, number>,
  options: {
    readonly fallbackToImdb?: boolean;
    readonly animeFallbackSource?: "kitsu" | "anilist" | "myanimelist";
  } = {},
): WeightedRatingResult | undefined {
  let totalWeight = 0;
  let weightedSum = 0;
  const usedSources: string[] = [];

  for (const [rawKey, rawVal] of Object.entries(rawRatings)) {
    const source = SOURCE_ALIASES[rawKey.trim().toLowerCase()];
    if (!source) continue;
    const weight = weights[source] ?? 0;
    if (weight <= 0) continue;
    const norm = normalizeScoreTo100(source, rawVal);
    if (norm === undefined) continue;
    weightedSum += norm * weight;
    totalWeight += weight;
    usedSources.push(source);
  }

  let finalScore: number | undefined;
  let primarySource = usedSources[0] ?? "weighted";

  if (totalWeight > 0) {
    finalScore = Math.round(weightedSum / totalWeight);
    if (usedSources.length > 1) primarySource = "unified";
  } else {
    // Fallback strictly to available verified sources without treating missing as 0.
    const fallbackOrder: RatingSourceId[] = [];
    if (options.animeFallbackSource) fallbackOrder.push(options.animeFallbackSource);
    if (options.fallbackToImdb) fallbackOrder.push("imdb");
    for (const fb of fallbackOrder) {
      const val = rawRatings[fb];
      if (val === undefined) continue;
      const norm = normalizeScoreTo100(fb, val);
      if (norm !== undefined) {
        finalScore = Math.round(norm);
        primarySource = fb;
        usedSources.push(fb);
        break;
      }
    }
  }

  if (finalScore === undefined) return undefined;
  const outOf10 = finalScore / 10;
  return {
    score100: finalScore,
    score10: outOf10 === 10 ? "10" : outOf10.toFixed(1),
    primarySource,
    usedSources,
  };
}
