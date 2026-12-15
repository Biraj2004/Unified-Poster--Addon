import type { RenderProfile } from "../config/schema.ts";
import { boundsFromMetadata, fitLogoToBounds, type LogoVisibleBounds } from "../logos/bounds.ts";
import { resolveCollisionSafeLayout, type CompositionLayoutPlan } from "../logos/layout.ts";
import {
  getImageInfo,
  renderWithCloudflareImages,
  type ImageOverlayInput,
  type RenderImageResult,
  type TextOverlayInput,
} from "./images.ts";
import { createSolidRgbaPng } from "./png-fixture.ts";
import { getPresetDimensions } from "./presets.ts";
import { validateRenderedImage } from "./validate.ts";

export interface ComposeArtworkInput {
  readonly profile: RenderProfile;
  readonly baseBytes: Uint8Array;
  readonly logoBytes?: Uint8Array;
  readonly logoDimensions?: { readonly width: number; readonly height: number };
  readonly logoBounds?: LogoVisibleBounds;
  readonly ratingLabel?: string;
  readonly infoLineText?: string;
  readonly seasonLabel?: string;
  readonly artworkBrightness?: "dark" | "bright" | "mixed";
  readonly allowOverlays?: boolean;
}

export interface ComposeArtworkResult {
  readonly rendered: RenderImageResult;
  readonly layout: CompositionLayoutPlan;
  readonly digest: string;
}

/**
 * Creates a lightweight vertical gradient PNG overlay for contrast protection
 * behind title logos without heavy pixel processing on the full base image.
 */
function buildBottomGradientScrimPng(width: number, height: number): Uint8Array {
  const sampleW = 4;
  const sampleH = Math.max(24, Math.min(120, Math.round(height * 0.35)));
  return createSolidRgbaPng(sampleW, sampleH, (_x, y) => {
    const t = y / Math.max(1, sampleH - 1);
    const alpha = Math.round(Math.pow(t, 1.5) * 185);
    return [8, 10, 14, alpha];
  });
}

function buildPillOverlayPng(width: number, height: number, fillRgba: readonly [number, number, number, number]): Uint8Array {
  const w = Math.max(8, Math.round(width));
  const h = Math.max(8, Math.round(height));
  return createSolidRgbaPng(w, h, (x, y) => {
    const r = Math.min(6, Math.floor(h / 3));
    const dx = x < r ? r - x : x >= w - r ? x - (w - r - 1) : 0;
    const dy = y < r ? r - y : y >= h - r ? y - (h - r - 1) : 0;
    if (dx > 0 && dy > 0 && dx * dx + dy * dy > r * r) {
      return [0, 0, 0, 0];
    }
    return fillRgba;
  });
}

export async function composeArtwork(
  images: ImagesBinding,
  input: ComposeArtworkInput,
): Promise<ComposeArtworkResult> {
  const dims = getPresetDimensions(input.profile.shape, input.profile.preset);
  let resolvedDims = input.logoDimensions;
  if (!input.logoBounds && !resolvedDims && input.logoBytes) {
    try {
      const info = await getImageInfo(images, input.logoBytes);
      if (info?.width && info.height) {
        resolvedDims = { width: info.width, height: info.height };
      }
    } catch {
      // Ignore info() failures; fallback conservative ratio preserves logo placement.
    }
  }
  const logoBounds =
    input.logoBounds ??
    (input.logoBytes
      ? boundsFromMetadata(resolvedDims?.width ?? 400, resolvedDims?.height ?? 140)
      : undefined);

  const allowOptionalOverlays = input.allowOverlays !== false;
  const showRating =
    allowOptionalOverlays &&
    Boolean(input.ratingLabel) &&
    (input.profile.shape === "landscape"
      ? input.profile.landscapeShowBadge
      : input.profile.portraitShowRating);

  const layout = resolveCollisionSafeLayout({
    canvasWidth: dims.width,
    canvasHeight: dims.height,
    profile: input.profile,
    logoBounds,
    showRatingBadge: showRating,
    showInfoLine: Boolean(input.infoLineText) && input.profile.shape === "landscape",
    seasonLabel: allowOptionalOverlays ? input.seasonLabel : undefined,
    artworkBrightness: input.artworkBrightness,
  });

  const overlays: ImageOverlayInput[] = [];
  const texts: TextOverlayInput[] = [];

  if (layout.contrastTreatment === "bottom_gradient") {
    const scrimH = Math.round(dims.height * 0.36);
    overlays.push({
      bytes: buildBottomGradientScrimPng(dims.width, scrimH),
      width: dims.width,
      height: scrimH,
      fit: "cover",
      bottom: 0,
      left: 0,
    });
  } else if (layout.contrastTreatment === "localized_scrim" && layout.titleLogo) {
    const padX = 12;
    const padY = 8;
    const scrimW = Math.min(dims.width, layout.titleLogo.width + padX * 2);
    const scrimH = Math.min(dims.height, layout.titleLogo.height + padY * 2);
    overlays.push({
      bytes: buildPillOverlayPng(scrimW, scrimH, [8, 10, 14, 145]),
      width: scrimW,
      height: scrimH,
      fit: "cover",
      top: Math.max(0, layout.titleLogo.y - padY),
      left: Math.max(0, layout.titleLogo.x - padX),
    });
  }

  if (input.logoBytes && layout.titleLogo && logoBounds) {
    const isLandscape = input.profile.shape === "landscape";
    const maxLogoW = Math.round(dims.width * (isLandscape ? 0.42 : input.profile.logoMaxWidthRatio));
    const maxLogoH = Math.round(dims.height * (isLandscape ? 0.26 : input.profile.logoMaxHeightRatio));
    const fitted = fitLogoToBounds(logoBounds, maxLogoW, maxLogoH, input.profile.logoFit);
    const drawW = logoBounds.hasMeasuredAlpha ? fitted.renderWidth : layout.titleLogo.width;
    const drawH = logoBounds.hasMeasuredAlpha ? fitted.renderHeight : layout.titleLogo.height;
    overlays.push({
      bytes: input.logoBytes,
      width: drawW,
      height: drawH,
      fit: "contain",
      top: Math.max(0, Math.min(dims.height - 1, logoBounds.hasMeasuredAlpha ? layout.titleLogo.canvasDrawY : layout.titleLogo.y)),
      left: Math.max(0, Math.min(dims.width - 1, logoBounds.hasMeasuredAlpha ? layout.titleLogo.canvasDrawX : layout.titleLogo.x)),
    });
  }

  if (allowOptionalOverlays) {
    if (input.ratingLabel && layout.ratingBadge) {
      overlays.push({
        bytes: buildPillOverlayPng(layout.ratingBadge.width, layout.ratingBadge.height, [14, 20, 26, 220]),
        width: layout.ratingBadge.width,
        height: layout.ratingBadge.height,
        fit: "cover",
        top: layout.ratingBadge.y,
        left: layout.ratingBadge.x,
      });
      texts.push({
        text: input.ratingLabel,
        color: "#F8FAFC",
        size: Math.max(12, Math.round(layout.ratingBadge.height * 0.56)),
        top: layout.ratingBadge.y + Math.round(layout.ratingBadge.height * 0.22),
        left: layout.ratingBadge.x + 10,
      });
    }

    if (input.seasonLabel && layout.seasonBadge) {
      overlays.push({
        bytes: buildPillOverlayPng(layout.seasonBadge.width, layout.seasonBadge.height, [20, 92, 84, 225]),
        width: layout.seasonBadge.width,
        height: layout.seasonBadge.height,
        fit: "cover",
        top: layout.seasonBadge.y,
        left: layout.seasonBadge.x,
      });
      texts.push({
        text: input.seasonLabel,
        color: "#FFFFFF",
        size: Math.max(11, Math.round(layout.seasonBadge.height * 0.54)),
        top: layout.seasonBadge.y + Math.round(layout.seasonBadge.height * 0.22),
        left: layout.seasonBadge.x + 8,
      });
    }
  }

  const rendered = await renderWithCloudflareImages(images, {
    baseBytes: input.baseBytes,
    width: dims.width,
    height: dims.height,
    fit: "cover",
    gravity: "auto",
    format: input.profile.format,
    quality: input.profile.quality,
    overlays,
    texts,
  });

  const validation = await validateRenderedImage(rendered.bytes, rendered.contentType);
  if (!validation.valid || !validation.digest) {
    throw new Error(`Rendered image failed validation: ${validation.reason ?? "unknown"}`);
  }

  return {
    rendered,
    layout,
    digest: validation.digest,
  };
}
