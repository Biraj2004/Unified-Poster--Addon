import type { RenderProfile } from "../config/schema.ts";
import type { CanonicalContentIdentity } from "../identity/types.ts";
import type { ArtworkCandidate } from "../providers/types.ts";
import { rankLogoCandidates } from "./rank.ts";
import type { LogoCandidate } from "./validate.ts";

export interface LogoSelectionOutcome {
  readonly action: "apply_logo" | "keep_original_artwork" | "no_logo";
  readonly selectedLogo?: LogoCandidate;
  readonly candidates?: readonly LogoCandidate[];
  readonly reason: string;
}

/**
 * Decides whether and which external logo should be composited onto a poster,
 * or returned on the standalone `/logo` route.
 */
export function resolveLogoSelection(
  logoCandidates: readonly ArtworkCandidate[],
  identity: CanonicalContentIdentity,
  profile: RenderProfile,
  options: {
    readonly selectedArtwork?: ArtworkCandidate;
    readonly standaloneLogo?: boolean;
  } = {},
): LogoSelectionOutcome {
  // Never stamp an external title logo over artwork that already carries baked-in lettering
  // unless it is a standalone `/logo` request.
  if (
    !options.standaloneLogo &&
    options.selectedArtwork &&
    options.selectedArtwork.isTextless === false
  ) {
    return {
      action: "keep_original_artwork",
      reason: "underlying_artwork_already_titled",
    };
  }

  const ranked = rankLogoCandidates(logoCandidates, identity, profile);
  if (!ranked.selected) {
    return {
      action: "no_logo",
      reason: "no_verified_logo_in_priority_steps",
    };
  }

  return {
    action: "apply_logo",
    selectedLogo: ranked.selected,
    candidates: ranked.ranked,
    reason: `matched_lang_${ranked.selected.language ?? "neutral"}`,
  };
}
