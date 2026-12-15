import type { LogoFitMode } from "../config/schema.ts";

export interface LogoVisibleBounds {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly inkLeft: number;
  readonly inkTop: number;
  readonly inkRight: number;
  readonly inkBottom: number;
  readonly inkWidth: number;
  readonly inkHeight: number;
  readonly inkMass: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly hasMeasuredAlpha: boolean;
}

const SOLID_ALPHA_THRESHOLD = 128;
const OPTICAL_TARGET_SHARE = 0.589;
const STACKED_HEIGHT_MULTIPLIER = 1.35;

/**
 * Computes tight visible-ink bounds from an RGBA pixel buffer (used in visual
 * tests and offline/precomputed logo bounds without allocating on the hot path).
 * Returns undefined if the buffer is completely transparent or empty.
 */
export function analyzeRgbaLogoBounds(
  rgba: Uint8Array,
  width: number,
  height: number,
): LogoVisibleBounds | undefined {
  if (width <= 0 || height <= 0 || rgba.byteLength < width * height * 4) {
    return undefined;
  }

  let inkLeft = width;
  let inkTop = height;
  let inkRight = -1;
  let inkBottom = -1;
  let totalAlpha = 0;
  let weightedX = 0;
  let weightedY = 0;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const alpha = rgba[rowOffset + x * 4 + 3] ?? 0;
      if (alpha <= SOLID_ALPHA_THRESHOLD) continue;
      if (x < inkLeft) inkLeft = x;
      if (x > inkRight) inkRight = x;
      if (y < inkTop) inkTop = y;
      if (y > inkBottom) inkBottom = y;
      totalAlpha += alpha;
      weightedX += alpha * x;
      weightedY += alpha * y;
    }
  }

  if (inkRight < inkLeft || inkBottom < inkTop || totalAlpha <= 0) {
    return undefined;
  }

  return {
    canvasWidth: width,
    canvasHeight: height,
    inkLeft,
    inkTop,
    inkRight,
    inkBottom,
    inkWidth: inkRight - inkLeft + 1,
    inkHeight: inkBottom - inkTop + 1,
    inkMass: totalAlpha / 255,
    centerX: weightedX / totalAlpha,
    centerY: weightedY / totalAlpha,
    hasMeasuredAlpha: true,
  };
}

/**
 * Zero-CPU fallback bounds from provider dimensions when alpha pixel buffers
 * are not decoded on the Free Worker request path.
 */
export function boundsFromMetadata(width: number, height: number): LogoVisibleBounds {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  return {
    canvasWidth: safeW,
    canvasHeight: safeH,
    inkLeft: 0,
    inkTop: 0,
    inkRight: safeW - 1,
    inkBottom: safeH - 1,
    inkWidth: safeW,
    inkHeight: safeH,
    // Estimate ~55% opaque ink fill for typical typography clearlogos.
    inkMass: safeW * safeH * 0.55,
    centerX: (safeW - 1) / 2,
    centerY: (safeH - 1) / 2,
    hasMeasuredAlpha: false,
  };
}

export interface FittedLogoDimensions {
  readonly renderWidth: number;
  readonly renderHeight: number;
  readonly visibleWidth: number;
  readonly visibleHeight: number;
  readonly offsetCenterX: number;
  readonly bottomTrimPx: number;
}

/**
 * Fits a logo into `(maxWidth, maxHeight)` while preserving aspect ratio,
 * compensating for transparent padding, and giving stacked logos balanced
 * visual weight without clipping or stretching.
 */
export function fitLogoToBounds(
  bounds: LogoVisibleBounds,
  maxWidth: number,
  maxHeight: number,
  mode: LogoFitMode,
): FittedLogoDimensions {
  const safeMaxW = Math.max(1, Math.round(maxWidth));
  const safeMaxH = Math.max(1, Math.round(maxHeight));

  let scale: number;
  if (mode === "optical") {
    const opticalSize = Math.pow(
      Math.max(1, bounds.inkMass * bounds.inkWidth * bounds.inkHeight),
      0.25,
    );
    const targetOptical = OPTICAL_TARGET_SHARE * Math.sqrt(safeMaxW * safeMaxH);
    const isStacked = bounds.inkWidth < 1.2 * bounds.inkHeight;
    const capH = safeMaxH * (isStacked ? STACKED_HEIGHT_MULTIPLIER : 1.0);
    scale = Math.min(
      targetOptical / opticalSize,
      safeMaxW / bounds.inkWidth,
      capH / bounds.inkHeight,
    );
  } else {
    scale = Math.min(safeMaxW / bounds.inkWidth, safeMaxH / bounds.inkHeight);
  }

  // Prevent excessive upscaling of tiny low-resolution logos (> 2.5x looks blurry).
  if (!bounds.hasMeasuredAlpha && bounds.canvasWidth < 120) {
    scale = Math.min(scale, 2.5);
  }

  const renderWidth = Math.max(1, Math.round(bounds.canvasWidth * scale));
  const renderHeight = Math.max(1, Math.round(bounds.canvasHeight * scale));
  const visibleWidth = Math.max(1, Math.round(bounds.inkWidth * scale));
  const visibleHeight = Math.max(1, Math.round(bounds.inkHeight * scale));
  const offsetCenterX = bounds.centerX * scale;
  const bottomTrimPx = Math.max(0, Math.round((bounds.canvasHeight - 1 - bounds.inkBottom) * scale));

  return {
    renderWidth,
    renderHeight,
    visibleWidth,
    visibleHeight,
    offsetCenterX,
    bottomTrimPx,
  };
}
