import type { LogoPriorityStep, RenderProfile } from "../config/schema.ts";
import type { CanonicalContentIdentity } from "../identity/types.ts";
import type { ArtworkCandidate } from "../providers/types.ts";
import {
  classifyLogoCategory,
  validateLogoCandidate,
  type LogoCandidate,
} from "./validate.ts";

export function buildLogoLanguageSteps(
  priority: readonly LogoPriorityStep[],
  preferredLanguage: string,
  originalLanguage: string | undefined,
): string[] {
  const pref = preferredLanguage.trim().toLowerCase();
  const orig = originalLanguage?.trim().toLowerCase();
  const steps: string[] = [];

  const pushUnique = (lang: string | undefined) => {
    if (lang && !steps.includes(lang)) steps.push(lang);
  };

  for (const token of priority) {
    if (token === "art") continue;
    if (token === "native_if_original") {
      if (orig && pref === orig) pushUnique(pref);
    } else if (token === "native") {
      pushUnique(pref);
    } else if (token === "english") {
      pushUnique("en");
    } else if (token === "original") {
      pushUnique(orig);
    } else if (token === "neutral") {
      pushUnique("null");
    }
  }

  return steps;
}

function languageMatchRank(
  logoLang: string | null | undefined,
  steps: readonly string[],
): number {
  const norm = logoLang?.trim().toLowerCase() || "null";
  const base = norm.split("-")[0] ?? norm;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    if (step === norm || step === base) {
      return 1000 - i * 150;
    }
  }
  // Treat language-neutral ("null") logos as a safe low-priority fallback when no higher preference matched.
  if (norm === "null" && steps.length > 0) {
    return 150;
  }
  return -1;
}

export function scoreLogoCandidate(
  candidate: LogoCandidate,
  identity: CanonicalContentIdentity,
  languageSteps: readonly string[],
): number {
  const langScore = languageMatchRank(candidate.language, languageSteps);
  if (langScore < 0) return -1;

  let score = langScore;

  // Season-specific logos outrank franchise-level logos when targeting a specific season/cour.
  const targetSeason = identity.externalIds.tvdbSeason ?? identity.seasonNumber;
  if (targetSeason !== undefined && targetSeason > 1) {
    if (candidate.isSeasonSpecific && candidate.seasonNumber === targetSeason) {
      score += 400;
    } else if (candidate.isSeasonSpecific && candidate.seasonNumber !== targetSeason) {
      return -1;
    }
  } else if (candidate.isSeasonSpecific) {
    score += 50;
  }

  // Aspect usability: support both horizontal wordmarks and crest/emblem logos (1.0:1 to 6.5:1)
  // without letting an unvoted horizontal upload outrank a top-voted crest logo.
  if (candidate.width && candidate.height && candidate.height > 0) {
    const aspect = candidate.width / candidate.height;
    if (aspect >= 1.2 && aspect <= 5.5) {
      score += 35;
    } else if (aspect >= 1.0 && aspect <= 6.5) {
      score += 30;
    } else if (aspect >= 0.75 && aspect <= 10) {
      score += 15;
    }
    // Cap pixel-size bonus tightly at 600px wide so padded 4000px PNGs do not dominate.
    const effectiveW = Math.min(candidate.width, 600);
    score += Math.min(20, effectiveW / 30);
  }

  // Source & community quality tie-breakers.
  if (candidate.source === "tmdb") score += 25;
  else if (candidate.source === "fanart") score += 20;
  else if (candidate.source === "tvdb") score += 18;

  score += Math.min(35, (candidate.voteAverage ?? 0) * 4);
  if (candidate.voteCount !== undefined && candidate.voteCount >= 1) {
    score += 12;
  }
  score += Math.min(15, (candidate.providerScore ?? 0) / 100);

  return score;
}

export interface RankedLogosResult {
  readonly selected?: LogoCandidate;
  readonly ranked: readonly LogoCandidate[];
  readonly stepsTried: readonly string[];
}

export function rankLogoCandidates(
  rawCandidates: readonly ArtworkCandidate[],
  identity: CanonicalContentIdentity,
  profile: RenderProfile,
): RankedLogosResult {
  const steps = buildLogoLanguageSteps(
    profile.logoPriority,
    profile.outputLanguage,
    identity.originalLanguage,
  );

  const typed: LogoCandidate[] = [];
  for (const c of rawCandidates) {
    if (c.kind !== "logo") continue;
    const candidate: LogoCandidate = {
      ...c,
      kind: "logo",
      category: classifyLogoCategory(c, identity, profile.outputLanguage),
    };
    if (validateLogoCandidate(candidate, identity).valid) {
      typed.push(candidate);
    }
  }

  const scored = typed
    .map((candidate) => ({
      candidate,
      score: scoreLogoCandidate(candidate, identity, steps),
    }))
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => b.score - a.score);

  const ranked = scored.map((s) => s.candidate);
  return {
    selected: ranked[0],
    ranked,
    stepsTried: steps,
  };
}
