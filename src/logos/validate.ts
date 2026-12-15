import type { CanonicalContentIdentity } from "../identity/types.ts";
import type { ArtworkCandidate } from "../providers/types.ts";

export type LogoCategory =
  | "title"
  | "season_title"
  | "original_title"
  | "localized_title"
  | "studio"
  | "production"
  | "network"
  | "streaming"
  | "rating_source"
  | "award"
  | "format_badge";

export interface LogoCandidate extends ArtworkCandidate {
  readonly kind: "logo";
  readonly category: LogoCategory;
}

const TITLE_LOGO_CATEGORIES = new Set<LogoCategory>([
  "title",
  "season_title",
  "original_title",
  "localized_title",
]);

const MIN_LOGO_WIDTH = 16;
const MIN_LOGO_HEIGHT = 8;
const MAX_LOGO_ASPECT = 25;
const MIN_LOGO_ASPECT = 0.1;

export interface LogoValidationResult {
  readonly valid: boolean;
  readonly reason?:
    | "not_title_logo"
    | "unverified_identity"
    | "wrong_season"
    | "unsupported_svg"
    | "degenerate_dimensions"
    | "extreme_aspect_ratio"
    | "invalid_url";
}

export function isTitleLogoCategory(category: LogoCategory): boolean {
  return TITLE_LOGO_CATEGORIES.has(category);
}

export function classifyLogoCategory(
  candidate: ArtworkCandidate,
  identity: CanonicalContentIdentity,
  outputLanguage: string,
): LogoCategory {
  if (candidate.isSeasonSpecific && candidate.seasonNumber !== undefined) {
    return "season_title";
  }
  const lang = candidate.language?.toLowerCase();
  if (lang && identity.originalLanguage && lang === identity.originalLanguage) {
    return "original_title";
  }
  if (lang && lang === outputLanguage.toLowerCase()) {
    return "localized_title";
  }
  return "title";
}

export function validateLogoCandidate(
  candidate: LogoCandidate,
  identity: CanonicalContentIdentity,
): LogoValidationResult {
  if (!isTitleLogoCategory(candidate.category)) {
    return { valid: false, reason: "not_title_logo" };
  }
  if (!candidate.titleIdentityVerified) {
    return { valid: false, reason: "unverified_identity" };
  }
  const parsed = URL.parse(candidate.url);
  if (!parsed || parsed.protocol !== "https:") {
    return { valid: false, reason: "invalid_url" };
  }
  if (parsed.pathname.toLowerCase().endsWith(".svg")) {
    return { valid: false, reason: "unsupported_svg" };
  }
  if (
    candidate.isSeasonSpecific &&
    identity.seasonNumber !== undefined &&
    candidate.seasonNumber !== undefined &&
    candidate.seasonNumber !== identity.seasonNumber
  ) {
    return { valid: false, reason: "wrong_season" };
  }
  if (candidate.width !== undefined && candidate.height !== undefined) {
    if (candidate.width < MIN_LOGO_WIDTH || candidate.height < MIN_LOGO_HEIGHT) {
      return { valid: false, reason: "degenerate_dimensions" };
    }
    const aspect = candidate.width / candidate.height;
    if (aspect > MAX_LOGO_ASPECT || aspect < MIN_LOGO_ASPECT) {
      return { valid: false, reason: "extreme_aspect_ratio" };
    }
  }
  return { valid: true };
}
