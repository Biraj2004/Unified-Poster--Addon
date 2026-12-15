import type { ResourceBudgetConfig } from "../config/defaults.ts";

export type QuotaTier =
  | "normal"
  | "conserve"
  | "foreground_only"
  | "reject_new_transforms"
  | "cache_only";

export interface UsageSnapshot {
  readonly dayKey: string;
  readonly monthKey: string;
  readonly dailyRequests: number;
  readonly monthlyImageTransforms: number;
  readonly monthlyR2ClassA: number;
  readonly monthlyR2ClassB: number;
  readonly estimatedR2Bytes: number;
  readonly degraded?: boolean;
}

export function computeMaxUtilizationRatio(
  usage: UsageSnapshot,
  budgets: ResourceBudgetConfig,
): number {
  const ratios = [
    budgets.maxDailyWorkerRequests > 0
      ? usage.dailyRequests / budgets.maxDailyWorkerRequests
      : 1,
    budgets.maxMonthlyImageTransforms > 0
      ? usage.monthlyImageTransforms / budgets.maxMonthlyImageTransforms
      : 1,
    budgets.maxMonthlyR2ClassA > 0
      ? usage.monthlyR2ClassA / budgets.maxMonthlyR2ClassA
      : 1,
    budgets.maxMonthlyR2ClassB > 0
      ? usage.monthlyR2ClassB / budgets.maxMonthlyR2ClassB
      : 1,
    budgets.maxR2StorageBytes > 0
      ? usage.estimatedR2Bytes / budgets.maxR2StorageBytes
      : 1,
  ];
  return Math.max(...ratios);
}

export function evaluateQuotaTier(
  usage: UsageSnapshot,
  budgets: ResourceBudgetConfig,
): QuotaTier {
  if (usage.degraded) return "reject_new_transforms";
  const maxRatio = computeMaxUtilizationRatio(usage, budgets);
  if (maxRatio >= 1.0) return "cache_only";
  if (maxRatio >= 0.95) return "reject_new_transforms";
  if (maxRatio >= 0.85) return "foreground_only";
  if (maxRatio >= 0.7) return "conserve";
  return "normal";
}
