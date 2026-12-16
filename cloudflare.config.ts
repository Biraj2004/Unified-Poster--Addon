import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => {
  const enableR2 =
    mode === "development" || mode === "r2" || process.env.ENABLE_R2 === "true";

  return {
    worker: {
      name: "unifiedposter",
      compatibilityDate: "2026-11-23",
      entrypoint,
      // Keep telemetry disabled so signed URLs or tokens are never exported.
      observability: { enabled: false },
      cache: { enabled: false },
      exports: {
        ArtworkCacheTier: exports.worker({ cache: { enabled: true } }),
      },
      assets: {
        runWorkerFirst: ["/api/*", "/poc/*", "/artwork/*", "/poster", "/logo", "/thumbnail", "/up1.*/*"],
      },
      env: {
        IMAGES: bindings.images(),
        // R2 is optional: omit in default deploy for zero-card Workers Free + Images Free + Edge Cache.
        // Deploy with `npx cf deploy -m r2` (or ENABLE_R2=true) after enabling R2 and billing alerts.
        ...(enableR2 && {
          ARTWORK_BUCKET: bindings.r2({ name: "unifiedposter-artwork" }),
        }),
        PUBLIC_ARTWORK_LIMIT: bindings.rateLimit({
          namespace: "24091",
          simple: { period: 60, limit: 240 },
        }),
        ...(process.env.REQUIRE_SIGNED_PUBLIC_URLS && {
          REQUIRE_SIGNED_PUBLIC_URLS: bindings.text(
            process.env.REQUIRE_SIGNED_PUBLIC_URLS === "true" ? "true" : "false",
          ),
        }),
        MAX_DAILY_WORKER_REQUESTS: bindings.text("10000"),
        MAX_MONTHLY_IMAGE_TRANSFORMS: bindings.text("3000"),
        MAX_R2_STORAGE_BYTES: bindings.text("2000000000"),
        MAX_MONTHLY_R2_CLASS_A: bindings.text("100000"),
        MAX_MONTHLY_R2_CLASS_B: bindings.text("1000000"),
        R2_STORAGE_CEILING_BYTES: bindings.text("3000000000"),
        R2_CLASS_A_CEILING: bindings.text("150000"),
        R2_CLASS_B_CEILING: bindings.text("1500000"),
        ALLOW_PAID_SERVICES: bindings.text("false"),
        ENABLE_BACKGROUND_WARMING: bindings.text("false"),
        ENABLE_LIVE_RENDER_TESTS: bindings.text("false"),
        ENABLE_ANIMATED_POSTERS: bindings.text("false"),
        ENABLE_EXPENSIVE_ENRICHMENT: bindings.text("false"),
        ...(mode === "development" && {
          ADMIN_TOKEN: bindings.secret(),
          POSTER_SIGNING_SECRET: bindings.secret(),
          TMDB_API_KEY: bindings.secret(),
          MDBLIST_API_KEY: bindings.secret(),
          TVDB_API_KEY: bindings.secret(),
          FANART_API_KEY: bindings.secret(),
          MAL_CLIENT_ID: bindings.secret(),
        }),
      },
    },
  };
});
