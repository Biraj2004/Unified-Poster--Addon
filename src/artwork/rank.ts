import type { RenderProfile } from "../config/schema.ts";
import { analyzeAnimeScope } from "../identity/anime.ts";
import type { CanonicalContentIdentity } from "../identity/types.ts";
import type { ArtworkCandidate, ArtworkProviderName } from "../providers/types.ts";

export interface RankedArtworkResult {
  readonly primary?: ArtworkCandidate;
  readonly ranked: readonly ArtworkCandidate[];
}

function matchesTargetKind(candidate: ArtworkCandidate, shape: RenderProfile["shape"]): boolean {
  if (shape === "poster") return candidate.kind === "poster";
  if (shape === "landscape") return candidate.kind === "landscape" || candidate.kind === "backdrop";
  if (shape === "thumbnail") return candidate.kind === "thumbnail" || candidate.kind === "backdrop";
  return candidate.kind === "logo";
}

function aspectCompatibilityScore(
  candidate: ArtworkCandidate,
  shape: RenderProfile["shape"],
): number {
  if (!candidate.width || !candidate.height || candidate.height <= 0) return 0;
  const ratio = candidate.width / candidate.height;
  if (shape === "poster") {
    const diff = Math.abs(ratio - 2 / 3);
    return diff <= 0.08 ? 40 : Math.max(0, 20 - diff * 40);
  }
  if (shape === "landscape" || shape === "thumbnail") {
    const diff = Math.abs(ratio - 16 / 9);
    return diff <= 0.15 ? 40 : Math.max(0, 20 - diff * 30);
  }
  return 0;
}

function sourcePreferenceScore(
  source: ArtworkProviderName,
  identity: CanonicalContentIdentity,
  profile: RenderProfile,
): number {
  if (identity.isAnime) {
    const pref = profile.animePosterSource;
    if (pref === "tvdb") {
      if (source === "tvdb") return 120;
      if (source === "tmdb") return 85;
      if (source === "fanart") return 75;
      if (source === "kitsu") return 65;
      if (source === "anilist") return 55;
    } else if (pref === "fanart") {
      if (source === "fanart") return 120;
      if (source === "tvdb") return 85;
      if (source === "tmdb") return 75;
      if (source === "kitsu") return 65;
    } else if (pref === "native") {
      if (source === "kitsu") return 120;
      if (source === "anilist") return 105;
      if (source === "tvdb") return 80;
      if (source === "tmdb") return 70;
    } else {
      if (source === "tmdb") return 120;
      if (source === "tvdb") return 85;
      if (source === "fanart") return 75;
      if (source === "kitsu") return 65;
    }
    return 40;
  }

  if (source === "tmdb") return 110;
  if (source === "tvdb") return 95;
  if (source === "fanart") return 85;
  if (source === "unifiedmeta") return 80;
  return 50;
}

function languageAndTextScore(
  candidate: ArtworkCandidate,
  identity: CanonicalContentIdentity,
  profile: RenderProfile,
): number {
  const origLang = identity.originalLanguage;
  const candLang = candidate.language?.toLowerCase() ?? null;

  // For original-art mode on portrait posters (or when "art" disables external logos),
  // preserve native original-language posters (e.g. Bengali/Korean/Japanese) rather than
  // forcing English or stripping regional releases. Landscape/thumbnail shapes keep
  // clean textless artwork primary so transparent title logos remain legible.
  const keepTitledPortrait =
    profile.shape === "poster" &&
    (profile.useOriginalArt || profile.logoPriority.includes("art"));
  if (keepTitledPortrait) {
    if (origLang && candLang === origLang) return 110;
    if (candLang === profile.outputLanguage) return 90;
    if (candLang === "en") return 80;
    if (candLang !== null && candidate.isTextless !== true) return 60;
    return 25;
  }

  // When textless is preferred for external logo compositing:
  // Never treat explicitly non-textless art (e.g. Kitsu/AniList key visuals with baked titles)
  // as textless merely because language is null.
  if (candidate.isTextless === true || (candidate.isTextless !== false && candLang === null)) {
    return 100;
  }
  if (candLang === profile.outputLanguage) return 65;
  if (origLang && candLang === origLang) return 55;
  if (candLang === "en") return 45;
  return candidate.isTextless === false ? 30 : 15;
}

export function scoreArtworkCandidate(
  candidate: ArtworkCandidate,
  identity: CanonicalContentIdentity,
  profile: RenderProfile,
): number {
  if (!candidate.titleIdentityVerified) return -1;

  const animeScope = identity.isAnime ? analyzeAnimeScope(identity) : undefined;
  let score = 0;

  // 1. Season/cour specificity: exact season artwork strictly outranks generic parent art.
  if (profile.shape === "thumbnail" && candidate.kind === "thumbnail") {
    score += 1000;
  }
  if (animeScope?.requiresSeasonArtwork || (identity.seasonNumber !== undefined && identity.seasonNumber > 1)) {
    const targetSeason =
      candidate.source === "tmdb"
        ? (identity.externalIds.tmdbSeason ?? identity.seasonNumber)
        : (identity.externalIds.tvdbSeason ?? identity.seasonNumber);
    if (candidate.isSeasonSpecific && candidate.seasonNumber !== undefined && candidate.seasonNumber === targetSeason) {
      score += 500;
    } else if (candidate.isSeasonSpecific && (candidate.source === "kitsu" || candidate.source === "anilist")) {
      // Native anime provider artwork is inherently scoped to the exact season/cour/OVA entry.
      score += 420;
    } else if (candidate.seasonNumber !== undefined && candidate.seasonNumber !== targetSeason) {
      return -1;
    }
  } else if (candidate.isSeasonSpecific && identity.seasonNumber !== undefined) {
    score += identity.seasonNumber > 1 ? 120 : 15;
  }

  // 2. Source preference (never overrides season accuracy above).
  score += sourcePreferenceScore(candidate.source, identity, profile);

  // 3. Language & textlessness.
  score += languageAndTextScore(candidate, identity, profile);

  // 4. Aspect ratio compatibility.
  score += aspectCompatibilityScore(candidate, profile.shape);

  // 5. Community vote confidence: penalize unvoted or poorly rated TMDB "No Language" uploads
  // (frequently mis-tagged theatrical/IMAX promos) while boosting strongly voted art.
  let voteConfidenceBonus = 0;
  if (candidate.source === "tmdb" && candidate.isTextless && candidate.voteCount !== undefined) {
    const avg = candidate.voteAverage ?? 0;
    if (candidate.voteCount === 0) voteConfidenceBonus = -65;
    else if (candidate.voteCount < 3 || avg < 3.5) voteConfidenceBonus = -55;
    else if (candidate.voteCount >= 4 && avg >= 4.5) voteConfidenceBonus = 15;
  } else if (candidate.voteCount !== undefined && candidate.voteCount >= 5 && (candidate.voteAverage ?? 0) >= 6.0) {
    voteConfidenceBonus = candidate.voteCount >= 10 && (candidate.voteAverage ?? 0) >= 7.0 ? 22 : 15;
  }
  const hasVerifiedVotes = candidate.voteCount === undefined || candidate.voteCount > 0;
  const votePart = hasVerifiedVotes ? Math.min(25, (candidate.voteAverage ?? 0) * 2.5) : 0;
  const resPart =
    candidate.width && candidate.height
      ? Math.min(20, Math.sqrt(candidate.width * candidate.height) / 100)
      : 0;
  const providerScorePart = candidate.providerScore ? Math.min(20, candidate.providerScore / 5000) : 0;

  return score + voteConfidenceBonus + votePart + resPart + providerScorePart;
}

export function rankArtworkCandidates(
  candidates: readonly ArtworkCandidate[],
  identity: CanonicalContentIdentity,
  profile: RenderProfile,
): RankedArtworkResult {
  const scored = candidates
    .filter((c) => matchesTargetKind(c, profile.shape) && c.titleIdentityVerified)
    .map((candidate) => ({
      candidate,
      score: scoreArtworkCandidate(candidate, identity, profile),
    }))
    .filter((item) => item.score >= 0)
    .sort((a, b) => b.score - a.score);

  const ranked = scored.map((s) => s.candidate);
  return {
    primary: ranked[0],
    ranked,
  };
}
