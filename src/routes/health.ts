import { APP_NAME, APP_VERSION, RENDERER_COMPAT_VERSION } from "../config/defaults.ts";
import { normalizeEnvConfig } from "../config/normalize.ts";

export interface HealthContext {
  readonly env: Record<string, unknown>;
}

export function handleHealthRequest(ctx: HealthContext): Response {
  const runtime = normalizeEnvConfig(ctx.env);
  const hasImages = Boolean(ctx.env.IMAGES && typeof ctx.env.IMAGES === "object");
  const hasR2 = Boolean(ctx.env.ARTWORK_BUCKET && typeof ctx.env.ARTWORK_BUCKET === "object");

  const isLocked = ctx.env.REQUIRE_SIGNED_PUBLIC_URLS === "true";

  const payload = {
    ok: true,
    service: APP_NAME,
    version: APP_VERSION,
    rendererVersion: RENDERER_COMPAT_VERSION,
    bindings: {
      images: hasImages,
      r2: hasR2,
      locked: isLocked,
    },
    budgets: {
      maxDailyWorkerRequests: runtime.budgets.maxDailyWorkerRequests,
      maxMonthlyImageTransforms: runtime.budgets.maxMonthlyImageTransforms,
      maxR2StorageBytes: runtime.budgets.maxR2StorageBytes,
      maxMonthlyR2ClassA: runtime.budgets.maxMonthlyR2ClassA,
      maxMonthlyR2ClassB: runtime.budgets.maxMonthlyR2ClassB,
      allowPaidServices: runtime.budgets.allowPaidServices,
      backgroundWarming: runtime.budgets.enableBackgroundWarming,
    },
  };

  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
    },
  });
}
