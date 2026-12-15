import { RENDERER_COMPAT_VERSION } from "../config/defaults.ts";
import type { RenderProfile } from "../config/schema.ts";
import type { CanonicalContentIdentity } from "../identity/types.ts";
import { sha256Hex } from "../render/validate.ts";

export const MAPPING_SCHEMA_VERSION = "m1";
export const LAYOUT_COMPAT_VERSION = "l1";

export interface ArtworkCacheKeyInput {
  readonly identity: CanonicalContentIdentity;
  readonly profile: RenderProfile;
  readonly sourceFingerprint?: string;
  readonly logoFingerprint?: string;
  readonly visibleRating?: string;
  readonly ratingWeightsSpec?: string;
  readonly tenantScope?: string;
}

export function normalizeProfileForKey(profile: RenderProfile): Record<string, unknown> {
  return {
    shape: profile.shape,
    preset: profile.preset,
    format: profile.format,
    quality: profile.quality,
    logoPriority: profile.logoPriority,
    logoFit: profile.logoFit,
    logoShadow: profile.logoShadow,
    logoMaxWidthRatio: profile.logoMaxWidthRatio,
    logoMaxHeightRatio: profile.logoMaxHeightRatio,
    logoBottomRatio: profile.logoBottomRatio,
    logoBottomAnchor: profile.logoBottomAnchor,
    portraitShowRating: profile.portraitShowRating,
    landscapeShowBadge: profile.landscapeShowBadge,
    landscapeBadgePos: profile.landscapeBadgePos,
    animePosterSource: profile.animePosterSource,
    animeProviderSource: profile.animeProviderSource,
    useOriginalArt: profile.useOriginalArt,
    outputLanguage: profile.outputLanguage,
  };
}

export async function buildArtworkCacheKeys(input: ArtworkCacheKeyInput): Promise<{
  readonly primaryKey: string;
  readonly lkgKey: string;
  readonly edgeCachePath: string;
  readonly profileDigest: string;
}> {
  const profileDigest = (
    await sha256Hex(JSON.stringify(normalizeProfileForKey(input.profile)))
  ).slice(0, 16);

  const scopePrefix = input.tenantScope ? `t/${input.tenantScope.slice(0, 16)}` : "public";
  const keyDigest = await sha256Hex(
    JSON.stringify([
      RENDERER_COMPAT_VERSION,
      MAPPING_SCHEMA_VERSION,
      LAYOUT_COMPAT_VERSION,
      scopePrefix,
      input.identity.titleKey,
      input.profile.shape,
      input.profile.preset,
      input.profile.format,
      profileDigest,
      input.sourceFingerprint ?? "",
      input.logoFingerprint ?? "",
      input.visibleRating ?? "",
      input.ratingWeightsSpec ?? "",
    ]),
  );

  const ext =
    input.profile.format === "image/png"
      ? "png"
      : input.profile.format === "image/jpeg"
        ? "jpg"
        : "webp";

  return {
    primaryKey: `art/${RENDERER_COMPAT_VERSION}/${MAPPING_SCHEMA_VERSION}/${scopePrefix}/${keyDigest}.${ext}`,
    lkgKey: `lkg/${RENDERER_COMPAT_VERSION}/${MAPPING_SCHEMA_VERSION}/${scopePrefix}/${input.identity.titleKey.replaceAll(":", "_")}/${input.profile.shape}/${input.profile.preset}/${input.profile.outputLanguage}.${ext}`,
    edgeCachePath: `https://cache.unifiedposter.internal/${RENDERER_COMPAT_VERSION}/${scopePrefix}/${keyDigest}.${ext}`,
    profileDigest,
  };
}
