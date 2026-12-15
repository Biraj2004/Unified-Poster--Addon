export const APP_NAME = "UnifiedPoster";
export const APP_VERSION = "0.1.0";
export const RENDERER_COMPAT_VERSION = "r2";

export type ArtworkShape = "poster" | "landscape" | "thumbnail" | "logo";
export type PresetTier = "compact" | "standard" | "large";
export type OutputFormat = "image/webp" | "image/jpeg" | "image/png";

export interface Dimensions {
  readonly width: number;
  readonly height: number;
}

export const PORTRAIT_PRESETS: Record<PresetTier, Dimensions> = {
  compact: { width: 300, height: 450 },
  standard: { width: 500, height: 750 },
  large: { width: 600, height: 900 },
};

export const LANDSCAPE_PRESETS: Record<PresetTier, Dimensions> = {
  compact: { width: 320, height: 180 },
  standard: { width: 640, height: 360 },
  large: { width: 960, height: 540 },
};

export const THUMBNAIL_PRESETS: Record<PresetTier, Dimensions> = {
  compact: { width: 320, height: 180 },
  standard: { width: 480, height: 270 },
  large: { width: 640, height: 360 },
};

export interface ResourceBudgetConfig {
  readonly maxDailyWorkerRequests: number;
  readonly maxMonthlyImageTransforms: number;
  readonly maxR2StorageBytes: number;
  readonly maxMonthlyR2ClassA: number;
  readonly maxMonthlyR2ClassB: number;
  readonly allowPaidServices: boolean;
  readonly enableBackgroundWarming: boolean;
  readonly enableAnimatedPosters: boolean;
  readonly enableExpensiveEnrichment: boolean;
}

export const DEFAULT_BUDGETS: ResourceBudgetConfig = {
  maxDailyWorkerRequests: 10_000,
  maxMonthlyImageTransforms: 3_000,
  maxR2StorageBytes: 2_000_000_000,
  maxMonthlyR2ClassA: 100_000,
  maxMonthlyR2ClassB: 1_000_000,
  allowPaidServices: false,
  enableBackgroundWarming: false,
  enableAnimatedPosters: false,
  enableExpensiveEnrichment: false,
};

export const HARD_BUDGET_CEILINGS = {
  maxDailyWorkerRequests: 10_000,
  maxMonthlyImageTransforms: 3_000,
  maxR2StorageBytes: 3_000_000_000,
  maxMonthlyR2ClassA: 150_000,
  maxMonthlyR2ClassB: 1_500_000,
} as const;
