import {
  CLASSIFICATION_COLORS,
  CLASSIFICATION_LABELS,
  normalizeEpisodeClassification,
  type EpisodeClassification,
} from "../enrichment/annotations.ts";
import type { EpisodeCoordinates } from "../identity/types.ts";
import { validateExternalHttpsUrl } from "../shared/http.ts";

const TMDB_STILL_PATH_RE = /^\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/i;
const PLACEHOLDER_EPISODE_THUMBNAIL =
  /(?:^|\/)(?:missing(?:[-_]?thumbnail|[-_]?image)?|no[-_]?(?:thumbnail|image)|default[-_]?thumbnail|empty[-_]?thumbnail|placeholder[-_]?thumbnail|episode[-_]?placeholder)\.(?:png|jpe?g|webp|svg)$|\/missing\//i;
const ALLOWED_STILL_HOSTS = new Set([
  "image.tmdb.org",
  "artworks.thetvdb.com",
  "media.kitsu.app",
  "media.kitsu.io",
]);

export interface EpisodeThumbnailPlan {
  readonly coordinates: EpisodeCoordinates;
  readonly stillUrl: string;
  readonly classification?: EpisodeClassification;
  readonly classificationLabel?: string;
  readonly classificationColor?: string;
  readonly episodeRatingLabel?: string;
}

export function resolveSafeEpisodeStillUrl(rawStill: string | null | undefined): string | undefined {
  if (!rawStill) return undefined;
  const trimmed = rawStill.trim();
  if (!trimmed || trimmed.length > 512 || trimmed.includes("..")) return undefined;

  if (TMDB_STILL_PATH_RE.test(trimmed)) {
    return PLACEHOLDER_EPISODE_THUMBNAIL.test(trimmed)
      ? undefined
      : `https://image.tmdb.org/t/p/w780${trimmed}`;
  }

  const parsed = validateExternalHttpsUrl(trimmed, ALLOWED_STILL_HOSTS);
  if (!parsed || PLACEHOLDER_EPISODE_THUMBNAIL.test(parsed.pathname)) {
    return undefined;
  }
  return parsed.href;
}

export function buildEpisodeThumbnailPlan(input: {
  readonly coordinates: EpisodeCoordinates;
  readonly rawStill: string | null | undefined;
  readonly verifiedFillerCode?: string | null;
  readonly episodeRating?: number | null;
}): EpisodeThumbnailPlan | undefined {
  const stillUrl = resolveSafeEpisodeStillUrl(input.rawStill);
  if (!stillUrl) return undefined;

  // Never infer filler/canon status from title or episode number; accept only verified codes.
  const classification = normalizeEpisodeClassification(input.verifiedFillerCode);
  const ratingValid =
    typeof input.episodeRating === "number" &&
    Number.isFinite(input.episodeRating) &&
    input.episodeRating > 0 &&
    input.episodeRating <= 10;

  return {
    coordinates: input.coordinates,
    stillUrl,
    ...(classification
      ? {
          classification,
          classificationLabel: CLASSIFICATION_LABELS[classification],
          classificationColor: CLASSIFICATION_COLORS[classification],
        }
      : {}),
    ...(ratingValid ? { episodeRatingLabel: input.episodeRating!.toFixed(1) } : {}),
  };
}
