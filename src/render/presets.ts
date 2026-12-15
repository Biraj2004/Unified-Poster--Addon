import {
  LANDSCAPE_PRESETS,
  PORTRAIT_PRESETS,
  THUMBNAIL_PRESETS,
  type ArtworkShape,
  type Dimensions,
  type PresetTier,
} from "../config/defaults.ts";

export interface PresetByteTarget {
  readonly minBytes: number;
  readonly targetMaxBytes: number;
  readonly defaultQuality: number;
}

export function getPresetDimensions(shape: ArtworkShape, preset: PresetTier): Dimensions {
  switch (shape) {
    case "poster":
      return PORTRAIT_PRESETS[preset];
    case "landscape":
      return LANDSCAPE_PRESETS[preset];
    case "thumbnail":
      return THUMBNAIL_PRESETS[preset];
    case "logo":
      return preset === "compact"
        ? { width: 320, height: 140 }
        : preset === "large"
          ? { width: 600, height: 260 }
          : { width: 480, height: 200 };
  }
}

export function getPresetByteTarget(shape: ArtworkShape, preset: PresetTier): PresetByteTarget {
  if (shape === "poster") {
    if (preset === "compact") return { minBytes: 4_000, targetMaxBytes: 45_000, defaultQuality: 78 };
    if (preset === "large") return { minBytes: 8_000, targetMaxBytes: 120_000, defaultQuality: 84 };
    return { minBytes: 6_000, targetMaxBytes: 85_000, defaultQuality: 82 };
  }
  if (shape === "landscape") {
    if (preset === "compact") return { minBytes: 4_000, targetMaxBytes: 55_000, defaultQuality: 78 };
    if (preset === "large") return { minBytes: 8_000, targetMaxBytes: 140_000, defaultQuality: 84 };
    return { minBytes: 6_000, targetMaxBytes: 120_000, defaultQuality: 82 };
  }
  if (shape === "thumbnail") {
    if (preset === "compact") return { minBytes: 2_500, targetMaxBytes: 35_000, defaultQuality: 76 };
    if (preset === "large") return { minBytes: 5_000, targetMaxBytes: 70_000, defaultQuality: 82 };
    return { minBytes: 3_500, targetMaxBytes: 48_000, defaultQuality: 80 };
  }
  return { minBytes: 500, targetMaxBytes: 60_000, defaultQuality: 90 };
}
