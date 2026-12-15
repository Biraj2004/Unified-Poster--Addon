import type { ArtworkShape } from "../config/defaults.ts";

export interface FreshnessPolicy {
  readonly edgeMaxAgeSec: number;
  readonly staleWhileRevalidateSec: number;
  readonly r2MaxAgeMs: number;
}

export function getFreshnessPolicy(
  shape: ArtworkShape,
  options: {
    readonly hasDynamicRating?: boolean;
    readonly isOngoing?: boolean;
    readonly isRecentOrUpcoming?: boolean;
  } = {},
): FreshnessPolicy {
  if (shape === "logo") {
    return {
      edgeMaxAgeSec: options.isRecentOrUpcoming ? 86_400 : 604_800, // 1d upcoming vs 7d stable
      staleWhileRevalidateSec: 2_592_000,
      r2MaxAgeMs: (options.isRecentOrUpcoming ? 3 : 30) * 86_400_000,
    };
  }
  if (options.isRecentOrUpcoming) {
    // Keep upcoming/current-year releases responsive so new key art & release-day posters arrive promptly.
    return {
      edgeMaxAgeSec: 3_600, // 1 hour
      staleWhileRevalidateSec: 21_600, // 6 hours
      r2MaxAgeMs: 12 * 3_600_000, // 12 hours
    };
  }
  if (options.isOngoing || options.hasDynamicRating) {
    return {
      edgeMaxAgeSec: 21_600, // 6 hours
      staleWhileRevalidateSec: 86_400,
      r2MaxAgeMs: 3 * 86_400_000,
    };
  }
  return {
    edgeMaxAgeSec: 86_400, // 24 hours
    staleWhileRevalidateSec: 604_800,
    r2MaxAgeMs: 30 * 86_400_000,
  };
}

export function shouldSkipRegeneration(
  stored: { readonly sourceFingerprint?: string; readonly visibleRating?: string; readonly createdAtMs: number },
  next: { readonly sourceFingerprint?: string; readonly visibleRating?: string },
  r2MaxAgeMs: number,
): boolean {
  if (Date.now() - stored.createdAtMs > r2MaxAgeMs) return false;
  if (stored.sourceFingerprint && next.sourceFingerprint && stored.sourceFingerprint !== next.sourceFingerprint) {
    return false;
  }
  if (next.visibleRating !== undefined && (stored.visibleRating ?? "") !== next.visibleRating) {
    return false;
  }
  return true;
}
