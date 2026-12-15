import type {
  ArtworkShape,
  OutputFormat,
  PresetTier,
  ResourceBudgetConfig,
} from "./defaults.ts";

export type LogoPriorityStep =
  | "native_if_original"
  | "native"
  | "english"
  | "original"
  | "neutral"
  | "art";

export type LogoFitMode = "optical" | "box";
export type LogoShadowMode = "off" | "soft" | "strong";
export type BadgePlacement = "top_left" | "top_right" | "bottom_left" | "bottom_right" | "hidden";
export type AnimeSourcePreference = "tvdb" | "tmdb" | "fanart" | "native";

export interface RenderProfile {
  readonly shape: ArtworkShape;
  readonly preset: PresetTier;
  readonly format: OutputFormat;
  readonly quality: number;
  readonly logoPriority: readonly LogoPriorityStep[];
  readonly logoFit: LogoFitMode;
  readonly logoShadow: LogoShadowMode;
  readonly logoMaxWidthRatio: number;
  readonly logoMaxHeightRatio: number;
  readonly logoBottomRatio: number;
  readonly logoBottomAnchor: boolean;
  readonly portraitShowRating: boolean;
  readonly landscapeShowBadge: boolean;
  readonly landscapeBadgePos: BadgePlacement;
  readonly animePosterSource: AnimeSourcePreference;
  readonly animeProviderSource: AnimeSourcePreference;
  readonly useOriginalArt: boolean;
  readonly outputLanguage: string;
}

export const DEFAULT_RENDER_PROFILE: RenderProfile = {
  shape: "poster",
  preset: "standard",
  format: "image/webp",
  quality: 82,
  logoPriority: ["native_if_original", "native", "english", "original"],
  logoFit: "optical",
  logoShadow: "soft",
  logoMaxWidthRatio: 0.76,
  logoMaxHeightRatio: 0.22,
  logoBottomRatio: 0.07,
  logoBottomAnchor: true,
  portraitShowRating: false,
  landscapeShowBadge: true,
  landscapeBadgePos: "top_left",
  animePosterSource: "tvdb",
  animeProviderSource: "tvdb",
  useOriginalArt: false,
  outputLanguage: "en",
};

export interface EnvRuntimeConfig {
  readonly budgets: ResourceBudgetConfig;
  readonly adminToken?: string;
  readonly signingSecret?: string;
}
