import {
  DEFAULT_BUDGETS,
  HARD_BUDGET_CEILINGS,
  type ArtworkShape,
  type OutputFormat,
  type PresetTier,
  type ResourceBudgetConfig,
} from "./defaults.ts";
import {
  DEFAULT_RENDER_PROFILE,
  type AnimeSourcePreference,
  type BadgePlacement,
  type EnvRuntimeConfig,
  type LogoFitMode,
  type LogoPriorityStep,
  type LogoShadowMode,
  type RenderProfile,
} from "./schema.ts";

const VALID_LOGO_STEPS = new Set<LogoPriorityStep>([
  "native_if_original",
  "native",
  "english",
  "original",
  "neutral",
  "art",
]);

const VALID_ANIME_SOURCES = new Set<AnimeSourcePreference>(["tvdb", "tmdb", "fanart", "native"]);
const VALID_BADGE_POS = new Set<BadgePlacement>([
  "top_left",
  "top_right",
  "bottom_left",
  "bottom_right",
  "hidden",
]);

function parseBoundedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!raw) return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isSafeInteger(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function parseBooleanFlag(raw: string | undefined, fallback: boolean): boolean {
  if (!raw) return fallback;
  const norm = raw.trim().toLowerCase();
  if (norm === "true" || norm === "1") return true;
  if (norm === "false" || norm === "0") return false;
  return fallback;
}

function clampFloat(raw: string | null, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function normalizeEnvConfig(env: Record<string, unknown>): EnvRuntimeConfig {
  const str = (key: string): string | undefined => {
    const val = env[key];
    return typeof val === "string" && val.trim().length > 0 ? val.trim() : undefined;
  };

  const maxR2StorageCeiling = parseBoundedInt(
    str("R2_STORAGE_CEILING_BYTES"),
    HARD_BUDGET_CEILINGS.maxR2StorageBytes,
    1_000_000,
    HARD_BUDGET_CEILINGS.maxR2StorageBytes,
  );
  const maxClassACeiling = parseBoundedInt(
    str("R2_CLASS_A_CEILING"),
    HARD_BUDGET_CEILINGS.maxMonthlyR2ClassA,
    1_000,
    HARD_BUDGET_CEILINGS.maxMonthlyR2ClassA,
  );
  const maxClassBCeiling = parseBoundedInt(
    str("R2_CLASS_B_CEILING"),
    HARD_BUDGET_CEILINGS.maxMonthlyR2ClassB,
    10_000,
    HARD_BUDGET_CEILINGS.maxMonthlyR2ClassB,
  );

  const budgets: ResourceBudgetConfig = {
    maxDailyWorkerRequests: parseBoundedInt(
      str("MAX_DAILY_WORKER_REQUESTS"),
      DEFAULT_BUDGETS.maxDailyWorkerRequests,
      100,
      HARD_BUDGET_CEILINGS.maxDailyWorkerRequests,
    ),
    maxMonthlyImageTransforms: parseBoundedInt(
      str("MAX_MONTHLY_IMAGE_TRANSFORMS"),
      DEFAULT_BUDGETS.maxMonthlyImageTransforms,
      0,
      HARD_BUDGET_CEILINGS.maxMonthlyImageTransforms,
    ),
    maxR2StorageBytes: parseBoundedInt(
      str("MAX_R2_STORAGE_BYTES"),
      DEFAULT_BUDGETS.maxR2StorageBytes,
      1_000_000,
      maxR2StorageCeiling,
    ),
    maxMonthlyR2ClassA: parseBoundedInt(
      str("MAX_MONTHLY_R2_CLASS_A"),
      DEFAULT_BUDGETS.maxMonthlyR2ClassA,
      1_000,
      maxClassACeiling,
    ),
    maxMonthlyR2ClassB: parseBoundedInt(
      str("MAX_MONTHLY_R2_CLASS_B"),
      DEFAULT_BUDGETS.maxMonthlyR2ClassB,
      10_000,
      maxClassBCeiling,
    ),
    // Never allow paid services automatically via env without explicit build/ops change.
    allowPaidServices: false,
    enableBackgroundWarming: parseBooleanFlag(
      str("ENABLE_BACKGROUND_WARMING"),
      DEFAULT_BUDGETS.enableBackgroundWarming,
    ),
    enableAnimatedPosters: parseBooleanFlag(
      str("ENABLE_ANIMATED_POSTERS"),
      DEFAULT_BUDGETS.enableAnimatedPosters,
    ),
    enableExpensiveEnrichment: parseBooleanFlag(
      str("ENABLE_EXPENSIVE_ENRICHMENT"),
      DEFAULT_BUDGETS.enableExpensiveEnrichment,
    ),
  };

  return {
    budgets,
    adminToken: str("ADMIN_TOKEN"),
    signingSecret: str("POSTER_SIGNING_SECRET"),
  };
}

export function normalizeShape(raw: string | null): ArtworkShape | null {
  if (!raw) return "poster";
  const v = raw.trim().toLowerCase();
  if (v === "poster" || v === "portrait" || v === "regular" || v === "{shape}") return "poster";
  if (v === "landscape" || v === "backdrop" || v === "wide") return "landscape";
  if (v === "thumbnail" || v === "episode") return "thumbnail";
  if (v === "logo") return "logo";
  return null;
}

export function normalizePreset(raw: string | null): PresetTier {
  const v = raw?.trim().toLowerCase();
  if (v === "compact" || v === "standard" || v === "large") return v;
  return "standard";
}

export function normalizeFormat(raw: string | null): OutputFormat {
  const v = raw?.trim().toLowerCase();
  if (v === "png" || v === "image/png") return "image/png";
  if (v === "jpeg" || v === "jpg" || v === "image/jpeg") return "image/jpeg";
  return "image/webp";
}

export function normalizeLogoPriority(raw: string | null): readonly LogoPriorityStep[] {
  if (!raw) return DEFAULT_RENDER_PROFILE.logoPriority;
  const out: LogoPriorityStep[] = [];
  for (const part of raw.split(",")) {
    const token = part.trim().toLowerCase();
    // Explicitly skip "text" fallback to preserve clean artwork while honoring later logo steps.
    if (token === "text") continue;
    if (VALID_LOGO_STEPS.has(token as LogoPriorityStep)) {
      const step = token as LogoPriorityStep;
      if (!out.includes(step)) out.push(step);
    }
  }
  return out.length > 0 ? out : DEFAULT_RENDER_PROFILE.logoPriority;
}

export function normalizeRenderProfile(params: URLSearchParams): RenderProfile | null {
  const shape = normalizeShape(params.get("shape"));
  if (!shape) return null;

  const getAlias = (longName: string, shortName: string): string | null =>
    params.get(longName) ?? params.get(shortName);

  const logoFitRaw = getAlias("logo_fit", "lfit")?.trim().toLowerCase();
  const logoFit: LogoFitMode = logoFitRaw === "box" ? "box" : "optical";

  const logoShadowRaw = getAlias("logo_shadow", "lsh")?.trim().toLowerCase();
  const logoShadow: LogoShadowMode =
    logoShadowRaw === "off" || logoShadowRaw === "strong" ? logoShadowRaw : "soft";

  const bpRaw = getAlias("badge_pos", "bp")?.trim().toLowerCase() as BadgePlacement | undefined;
  const landscapeBadgePos = bpRaw && VALID_BADGE_POS.has(bpRaw) ? bpRaw : "top_left";

  const psaRaw = getAlias("poster_source_anime", "psa")?.trim().toLowerCase() as
    | AnimeSourcePreference
    | undefined;
  const apaRaw = getAlias("anime_provider_art", "apa")?.trim().toLowerCase() as
    | AnimeSourcePreference
    | undefined;

  const rdmRaw = getAlias("rating_display_mode", "rdm")?.trim();
  const portraitShowRating = rdmRaw !== undefined ? rdmRaw !== "0" && rdmRaw !== "off" : false;

  const lsmRaw = getAlias("landscape_sash_mode", "_sm")?.trim().toLowerCase();
  const landscapeShowBadge = lsmRaw !== "hidden" && lsmRaw !== "off";

  const olRaw = getAlias("original_labels", "ol")?.trim().toLowerCase();
  const outputLanguage = olRaw && /^[a-z]{2}(?:-[a-z0-9]{2,4})?$/.test(olRaw) ? olRaw : "en";

  const uoaRaw = getAlias("use_original_art", "uoa")?.trim().toLowerCase();
  const useOriginalArt = uoaRaw ? uoaRaw === "1" || uoaRaw === "true" : false;

  const lbaRaw = getAlias("logo_bottom_anchor", "lba")?.trim().toLowerCase();
  const logoBottomAnchor = lbaRaw ? lbaRaw === "1" || lbaRaw === "true" : true;

  return {
    shape,
    preset: normalizePreset(params.get("preset")),
    format: normalizeFormat(params.get("fmt") ?? params.get("format")),
    quality: Math.round(clampFloat(params.get("q"), DEFAULT_RENDER_PROFILE.quality, 40, 95)),
    logoPriority: normalizeLogoPriority(getAlias("logo_priority", "lp")),
    logoFit,
    logoShadow,
    logoMaxWidthRatio: clampFloat(getAlias("logo_max_w_ratio", "lmwr"), 0.76, 0.25, 0.95),
    logoMaxHeightRatio: clampFloat(getAlias("logo_max_h_ratio", "lmhr"), 0.22, 0.08, 0.45),
    logoBottomRatio: clampFloat(getAlias("logo_bottom_ratio", "lbr"), 0.07, 0.02, 0.25),
    logoBottomAnchor,
    portraitShowRating,
    landscapeShowBadge,
    landscapeBadgePos,
    animePosterSource: psaRaw && VALID_ANIME_SOURCES.has(psaRaw) ? psaRaw : "tvdb",
    animeProviderSource: apaRaw && VALID_ANIME_SOURCES.has(apaRaw) ? apaRaw : "tvdb",
    useOriginalArt,
    outputLanguage,
  };
}
