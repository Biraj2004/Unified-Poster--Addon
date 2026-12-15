import type { BadgePlacement, RenderProfile } from "../config/schema.ts";
import { fitLogoToBounds, type LogoVisibleBounds } from "./bounds.ts";

export interface LayoutRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface CompositionLayoutPlan {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly subjectSafeZone: LayoutRect;
  readonly titleLogo?: LayoutRect & { readonly canvasDrawX: number; readonly canvasDrawY: number };
  readonly ratingBadge?: LayoutRect;
  readonly infoLine?: LayoutRect;
  readonly seasonBadge?: LayoutRect;
  readonly omittedElements: readonly string[];
  readonly contrastTreatment: "none" | "bottom_gradient" | "localized_scrim";
}

const EDGE_MARGIN_RATIO = 0.04;
const MIN_SEPARATION_PX = 8;
const MIN_READABLE_LOGO_W = 64;
const MIN_READABLE_LOGO_H = 18;

export function rectsOverlap(a: LayoutRect, b: LayoutRect, gap = MIN_SEPARATION_PX): boolean {
  return !(
    a.x + a.width + gap <= b.x ||
    b.x + b.width + gap <= a.x ||
    a.y + a.height + gap <= b.y ||
    b.y + b.height + gap <= a.y
  );
}

export function isInsideCanvas(rect: LayoutRect, canvasW: number, canvasH: number, margin: number): boolean {
  return (
    rect.x >= margin &&
    rect.y >= margin &&
    rect.x + rect.width <= canvasW - margin &&
    rect.y + rect.height <= canvasH - margin
  );
}

function cornerRect(
  placement: Exclude<BadgePlacement, "hidden">,
  width: number,
  height: number,
  canvasW: number,
  canvasH: number,
  margin: number,
): LayoutRect {
  const x = placement.endsWith("right") ? canvasW - margin - width : margin;
  const y = placement.startsWith("bottom") ? canvasH - margin - height : margin;
  return { x, y, width, height };
}

export interface LayoutInput {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly profile: RenderProfile;
  readonly logoBounds?: LogoVisibleBounds;
  readonly showRatingBadge: boolean;
  readonly showInfoLine?: boolean;
  readonly seasonLabel?: string;
  readonly artworkBrightness?: "dark" | "bright" | "mixed";
}

export function resolveCollisionSafeLayout(input: LayoutInput): CompositionLayoutPlan {
  const { canvasWidth: W, canvasHeight: H, profile } = input;
  const marginX = Math.max(10, Math.round(W * EDGE_MARGIN_RATIO));
  const marginY = Math.max(10, Math.round(H * EDGE_MARGIN_RATIO));
  const omitted: string[] = [];

  // Conservative upper-center subject safe zone (preserves faces when focal box is absent).
  const subjectSafeZone: LayoutRect = {
    x: Math.round(W * 0.22),
    y: Math.round(H * 0.12),
    width: Math.round(W * 0.56),
    height: Math.round(H * 0.44),
  };

  const reserved: LayoutRect[] = [];

  // 1. Place Title Logo (highest visual element priority after artwork/subject).
  let titleLogo: CompositionLayoutPlan["titleLogo"];
  if (input.logoBounds) {
    const isLandscape = profile.shape === "landscape";
    const maxLogoW = Math.round(W * (isLandscape ? 0.42 : profile.logoMaxWidthRatio));
    const maxLogoH = Math.round(H * (isLandscape ? 0.26 : profile.logoMaxHeightRatio));
    const fitted = fitLogoToBounds(input.logoBounds, maxLogoW, maxLogoH, profile.logoFit);

    if (fitted.visibleWidth >= MIN_READABLE_LOGO_W && fitted.visibleHeight >= MIN_READABLE_LOGO_H) {
      const bottomBaseline = H - Math.round(H * profile.logoBottomRatio);
      const visibleX = isLandscape
        ? marginX
        : Math.max(
            marginX,
            Math.min(
              W - marginX - fitted.visibleWidth,
              Math.round(W / 2 - fitted.visibleWidth / 2),
            ),
          );
      let visibleY = profile.logoBottomAnchor
        ? Math.max(marginY, bottomBaseline - fitted.visibleHeight)
        : Math.max(marginY, bottomBaseline - Math.round((maxLogoH + fitted.visibleHeight) / 2));

      // Keep portrait logos out of the conservative upper-center subject zone when room exists below.
      const safeBottom = subjectSafeZone.y + subjectSafeZone.height;
      if (!isLandscape && visibleY < safeBottom && safeBottom + fitted.visibleHeight <= H - marginY) {
        visibleY = safeBottom;
      }

      const inkLeftScaled = Math.round(
        (input.logoBounds.inkLeft / Math.max(1, input.logoBounds.canvasWidth)) * fitted.renderWidth,
      );
      const inkTopScaled = Math.round(
        (input.logoBounds.inkTop / Math.max(1, input.logoBounds.canvasHeight)) * fitted.renderHeight,
      );

      const logoRect: LayoutRect = {
        x: visibleX,
        y: visibleY,
        width: fitted.visibleWidth,
        height: fitted.visibleHeight,
      };
      titleLogo = {
        ...logoRect,
        canvasDrawX: visibleX - inkLeftScaled,
        canvasDrawY: visibleY - inkTopScaled,
      };
      reserved.push(logoRect);
    } else {
      omitted.push("title_logo_unreadable_size");
    }
  }

  // 2. Place Info Line on landscape (bottom-right, avoiding logo).
  let infoLine: LayoutRect | undefined;
  if (input.showInfoLine && profile.shape === "landscape") {
    const infoW = Math.round(W * 0.36);
    const infoH = Math.max(18, Math.round(H * 0.08));
    const candidate: LayoutRect = {
      x: W - marginX - infoW,
      y: H - marginY - infoH,
      width: infoW,
      height: infoH,
    };
    if (!reserved.some((r) => rectsOverlap(r, candidate))) {
      infoLine = candidate;
      reserved.push(candidate);
    } else {
      // Narrow the info line before dropping it.
      const compactW = Math.round(W * 0.24);
      const compact: LayoutRect = {
        x: W - marginX - compactW,
        y: H - marginY - infoH,
        width: compactW,
        height: infoH,
      };
      if (!reserved.some((r) => rectsOverlap(r, compact))) {
        infoLine = compact;
        reserved.push(compact);
      } else {
        omitted.push("info_line_collision");
      }
    }
  }

  // 3. Place Rating Badge using alternative permitted corners if primary corner collides.
  let ratingBadge: LayoutRect | undefined;
  if (input.showRatingBadge && profile.landscapeBadgePos !== "hidden") {
    const badgeW = Math.max(54, Math.round(W * 0.16));
    const badgeH = Math.max(24, Math.round(H * 0.065));
    const preferredOrder: Array<Exclude<BadgePlacement, "hidden">> = [
      profile.landscapeBadgePos,
      "top_left",
      "top_right",
      "bottom_right",
      "bottom_left",
    ];
    for (const pos of preferredOrder) {
      const candidate = cornerRect(pos, badgeW, badgeH, W, H, marginX);
      if (
        isInsideCanvas(candidate, W, H, marginX) &&
        !reserved.some((r) => rectsOverlap(r, candidate))
      ) {
        ratingBadge = candidate;
        reserved.push(candidate);
        break;
      }
    }
    if (!ratingBadge) omitted.push("rating_badge_collision");
  }

  // 4. Optional Season Indicator (lowest priority: omitted cleanly on collision).
  let seasonBadge: LayoutRect | undefined;
  if (input.seasonLabel) {
    const sW = Math.max(52, Math.round(W * 0.14));
    const sH = Math.max(22, Math.round(H * 0.055));
    const candidates: LayoutRect[] = [
      cornerRect("top_right", sW, sH, W, H, marginX),
      cornerRect("top_left", sW, sH, W, H, marginX),
    ];
    for (const cand of candidates) {
      if (isInsideCanvas(cand, W, H, marginX) && !reserved.some((r) => rectsOverlap(r, cand))) {
        seasonBadge = cand;
        reserved.push(cand);
        break;
      }
    }
    if (!seasonBadge) omitted.push("season_badge_collision");
  }

  const contrastTreatment: CompositionLayoutPlan["contrastTreatment"] =
    !titleLogo
      ? "none"
      : input.artworkBrightness === "bright" || input.artworkBrightness === "mixed"
        ? "bottom_gradient"
        : profile.logoShadow !== "off"
          ? "localized_scrim"
          : "none";

  return {
    canvasWidth: W,
    canvasHeight: H,
    subjectSafeZone,
    titleLogo,
    ratingBadge,
    infoLine,
    seasonBadge,
    omittedElements: omitted,
    contrastTreatment,
  };
}
