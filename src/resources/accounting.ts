import type { UsageSnapshot } from "./budgets.ts";

function utcDayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function utcMonthKey(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

export class IsolateResourceTracker {
  private dayKey = utcDayKey();
  private monthKey = utcMonthKey();
  private dailyRequests = 0;
  private monthlyImageTransforms = 0;
  private monthlyR2ClassA = 0;
  private monthlyR2ClassB = 0;
  private estimatedR2Bytes = 0;
  private degraded = false;

  private rolloverIfNeeded(now = new Date()): void {
    const d = utcDayKey(now);
    const m = utcMonthKey(now);
    if (d !== this.dayKey) {
      this.dayKey = d;
      this.dailyRequests = 0;
    }
    if (m !== this.monthKey) {
      this.monthKey = m;
      this.monthlyImageTransforms = 0;
      this.monthlyR2ClassA = 0;
      this.monthlyR2ClassB = 0;
    }
  }

  recordRequest(now = new Date()): void {
    this.rolloverIfNeeded(now);
    this.dailyRequests += 1;
  }

  recordTransforms(units: number, now = new Date()): void {
    this.rolloverIfNeeded(now);
    if (Number.isFinite(units) && units > 0) {
      this.monthlyImageTransforms += Math.ceil(units);
    }
  }

  recordR2ClassA(count = 1, addedBytes = 0, now = new Date()): void {
    this.rolloverIfNeeded(now);
    this.monthlyR2ClassA += Math.max(0, Math.round(count));
    this.estimatedR2Bytes = Math.max(0, this.estimatedR2Bytes + Math.round(addedBytes));
  }

  recordR2ClassB(count = 1, now = new Date()): void {
    this.rolloverIfNeeded(now);
    this.monthlyR2ClassB += Math.max(0, Math.round(count));
  }

  markDegraded(degraded: boolean): void {
    this.degraded = degraded;
  }

  snapshot(now = new Date()): UsageSnapshot {
    this.rolloverIfNeeded(now);
    return {
      dayKey: this.dayKey,
      monthKey: this.monthKey,
      dailyRequests: this.dailyRequests,
      monthlyImageTransforms: this.monthlyImageTransforms,
      monthlyR2ClassA: this.monthlyR2ClassA,
      monthlyR2ClassB: this.monthlyR2ClassB,
      estimatedR2Bytes: this.estimatedR2Bytes,
      degraded: this.degraded,
    };
  }

  reset(): void {
    this.dayKey = utcDayKey();
    this.monthKey = utcMonthKey();
    this.dailyRequests = 0;
    this.monthlyImageTransforms = 0;
    this.monthlyR2ClassA = 0;
    this.monthlyR2ClassB = 0;
    this.estimatedR2Bytes = 0;
    this.degraded = false;
  }
}

export const isolateResourceTracker = new IsolateResourceTracker();
