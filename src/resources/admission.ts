import type { ResourceBudgetConfig } from "../config/defaults.ts";
import { evaluateQuotaTier, type QuotaTier, type UsageSnapshot } from "./budgets.ts";

export type RenderTrafficClass = "foreground" | "preview" | "warming";

export interface AdmissionDecision {
  readonly admitted: boolean;
  readonly tier: QuotaTier;
  readonly allowCacheRead: boolean;
  readonly allowR2Write: boolean;
  readonly simplifyOverlays: boolean;
  readonly reason: string;
}

export function evaluateRenderAdmission(
  usage: UsageSnapshot,
  budgets: ResourceBudgetConfig,
  trafficClass: RenderTrafficClass,
  estimatedTransformCost = 1,
): AdmissionDecision {
  const tier = evaluateQuotaTier(usage, budgets);

  if (trafficClass === "warming" && !budgets.enableBackgroundWarming) {
    return {
      admitted: false,
      tier,
      allowCacheRead: true,
      allowR2Write: false,
      simplifyOverlays: false,
      reason: "background_warming_disabled",
    };
  }

  if (tier === "cache_only") {
    return {
      admitted: false,
      tier,
      allowCacheRead: true,
      allowR2Write: false,
      simplifyOverlays: true,
      reason: "quota_exhausted_cache_only",
    };
  }

  if (tier === "reject_new_transforms") {
    return {
      admitted: false,
      tier,
      allowCacheRead: true,
      allowR2Write: false,
      simplifyOverlays: true,
      reason: "quota_above_95_percent",
    };
  }

  if (
    usage.monthlyImageTransforms + estimatedTransformCost >
    budgets.maxMonthlyImageTransforms
  ) {
    return {
      admitted: false,
      tier: "cache_only",
      allowCacheRead: true,
      allowR2Write: false,
      simplifyOverlays: true,
      reason: "transform_budget_would_exceed",
    };
  }

  if (tier === "conserve" && trafficClass === "warming") {
    return {
      admitted: false,
      tier,
      allowCacheRead: true,
      allowR2Write: false,
      simplifyOverlays: false,
      reason: "warming_paused_at_70_percent",
    };
  }

  if (tier === "foreground_only" && trafficClass !== "foreground") {
    return {
      admitted: false,
      tier,
      allowCacheRead: true,
      allowR2Write: false,
      simplifyOverlays: true,
      reason: "non_foreground_paused_at_85_percent",
    };
  }

  return {
    admitted: true,
    tier,
    allowCacheRead: true,
    allowR2Write: true,
    simplifyOverlays: tier === "foreground_only",
    reason: "admitted",
  };
}
