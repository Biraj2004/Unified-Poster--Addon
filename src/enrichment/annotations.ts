export type EpisodeClassification =
  | "manga"
  | "anime"
  | "filler"
  | "mixed"
  | "recap"
  | "lightnovel"
  | "manhwa";

const VALID_CLASSIFICATIONS = new Set<EpisodeClassification>([
  "manga",
  "anime",
  "filler",
  "mixed",
  "recap",
  "lightnovel",
  "manhwa",
]);

export const CLASSIFICATION_LABELS: Record<EpisodeClassification, string> = {
  manga: "Manga Canon",
  anime: "Anime Canon",
  filler: "Filler",
  mixed: "Mixed Canon",
  recap: "Recap",
  lightnovel: "Novel Canon",
  manhwa: "Manhwa Canon",
};

export const CLASSIFICATION_COLORS: Record<EpisodeClassification, string> = {
  manga: "#22C55E",
  anime: "#A78BFA",
  filler: "#F59E0B",
  mixed: "#38BDF8",
  recap: "#94A3B8",
  lightnovel: "#F472B6",
  manhwa: "#EF4444",
};

export function normalizeEpisodeClassification(
  raw: string | null | undefined,
): EpisodeClassification | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === "canon") return "manga";
  if (VALID_CLASSIFICATIONS.has(cleaned as EpisodeClassification)) {
    return cleaned as EpisodeClassification;
  }
  return undefined;
}
