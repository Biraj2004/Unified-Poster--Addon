import { describe, expect, it } from "vitest";
import { coalesceInflight } from "../../src/cache/deduplicate.ts";
import { buildArtworkCacheKeys } from "../../src/cache/keys.ts";
import { shouldSkipRegeneration } from "../../src/cache/refresh.ts";
import { readR2Artwork, writeR2Artwork } from "../../src/cache/storage.ts";
import { DEFAULT_BUDGETS } from "../../src/config/defaults.ts";
import { DEFAULT_RENDER_PROFILE } from "../../src/config/schema.ts";
import { resolveBaseIdentity } from "../../src/identity/resolve.ts";
import { IsolateResourceTracker } from "../../src/resources/accounting.ts";
import { evaluateRenderAdmission } from "../../src/resources/admission.ts";

describe("Stage 6 cache continuity, deduplication, and quota protection", () => {
  it("excludes secrets/timestamps from cache keys and isolates tenants when configured", async () => {
    const id = resolveBaseIdentity({ id: "tt1375666", type: "movie" })!;
    const a = await buildArtworkCacheKeys({
      identity: id,
      profile: DEFAULT_RENDER_PROFILE,
      sourceFingerprint: "/poster1.jpg",
      visibleRating: "8.8",
    });
    const b = await buildArtworkCacheKeys({
      identity: id,
      profile: DEFAULT_RENDER_PROFILE,
      sourceFingerprint: "/poster1.jpg",
      visibleRating: "8.8",
    });
    const tenant = await buildArtworkCacheKeys({
      identity: id,
      profile: DEFAULT_RENDER_PROFILE,
      sourceFingerprint: "/poster1.jpg",
      visibleRating: "8.8",
      tenantScope: "tenant-alpha-digest",
    });

    expect(a.primaryKey).toBe(b.primaryKey);
    expect(a.primaryKey).not.toBe(tenant.primaryKey);
    expect(a.primaryKey).not.toContain("SECRET");
  });

  it("coalesces concurrent identical renders within isolate", async () => {
    let executions = 0;
    const work = async () => {
      executions += 1;
      await new Promise((r) => setTimeout(r, 15));
      return "rendered-bytes";
    };

    const [r1, r2, r3] = await Promise.all([
      coalesceInflight("k1", work),
      coalesceInflight("k1", work),
      coalesceInflight("k1", work),
    ]);

    expect(executions).toBe(1);
    expect(r1.value).toBe("rendered-bytes");
    expect(r2.value).toBe("rendered-bytes");
    expect(r3.coalesced || r1.coalesced || r2.coalesced).toBe(true);
  });

  it("skips regeneration when source fingerprint and visible rating are unchanged", () => {
    const stored = {
      sourceFingerprint: "/abc.jpg",
      visibleRating: "8.7",
      createdAtMs: Date.now() - 1000,
    };
    expect(
      shouldSkipRegeneration(stored, { sourceFingerprint: "/abc.jpg", visibleRating: "8.7" }, 60_000),
    ).toBe(true);
    expect(
      shouldSkipRegeneration(stored, { sourceFingerprint: "/abc.jpg", visibleRating: "8.8" }, 60_000),
    ).toBe(false);
  });

  it("reads and writes R2 artwork + LKG without performing redundant HEAD calls", async () => {
    const store = new Map<string, { body: Uint8Array; meta: Record<string, string> }>();
    let headCalls = 0;
    let getCalls = 0;

    const mockBucket = {
      async head() {
        headCalls += 1;
        return null;
      },
      async get(key: string) {
        getCalls += 1;
        const entry = store.get(key);
        if (!entry) return null;
        return {
          httpEtag: '"etag-1"',
          uploaded: new Date(),
          httpMetadata: { contentType: entry.meta.contentType },
          customMetadata: entry.meta,
          async arrayBuffer() {
            return entry.body.slice().buffer;
          },
        };
      },
      async put(key: string, value: Uint8Array, opts: { customMetadata?: Record<string, string> }) {
        store.set(key, { body: value, meta: opts.customMetadata ?? {} });
        return {};
      },
    } as unknown as R2Bucket;

    const writeRes = await writeR2Artwork(mockBucket, "art/v1/item.webp", new Uint8Array([1, 2, 3]), {
      contentType: "image/webp",
      cacheControl: "public, max-age=86400",
      writeLkg: true,
      lkgKey: "lkg/v1/item.webp",
    });
    expect(writeRes.writes).toBe(2);

    const readRes = await readR2Artwork(mockBucket, "art/v1/item.webp");
    expect(readRes?.bytes).toEqual(new Uint8Array([1, 2, 3]));
    expect(headCalls).toBe(0);
    expect(getCalls).toBe(1);
  });

  it("enforces 70% / 85% / 95% / 100% quota thresholds and fails safely when degraded", () => {
    const tracker = new IsolateResourceTracker();
    const warmingEnabledBudgets = { ...DEFAULT_BUDGETS, enableBackgroundWarming: true };

    // <70% -> normal
    tracker.recordTransforms(1000);
    expect(evaluateRenderAdmission(tracker.snapshot(), warmingEnabledBudgets, "warming").admitted).toBe(
      true,
    );

    // 70% -> conserve: warming paused, foreground admitted
    tracker.recordTransforms(1150); // 2150 / 3000 = 71.7%
    expect(evaluateRenderAdmission(tracker.snapshot(), warmingEnabledBudgets, "warming").admitted).toBe(
      false,
    );
    expect(
      evaluateRenderAdmission(tracker.snapshot(), warmingEnabledBudgets, "foreground").admitted,
    ).toBe(true);

    // 85% -> foreground_only: preview paused, foreground admitted with simplified overlays
    tracker.recordTransforms(450); // 2600 / 3000 = 86.7%
    expect(evaluateRenderAdmission(tracker.snapshot(), warmingEnabledBudgets, "preview").admitted).toBe(
      false,
    );
    const fg85 = evaluateRenderAdmission(tracker.snapshot(), warmingEnabledBudgets, "foreground");
    expect(fg85.admitted).toBe(true);
    expect(fg85.simplifyOverlays).toBe(true);

    // 95% -> reject new transforms
    tracker.recordTransforms(280); // 2880 / 3000 = 96%
    expect(
      evaluateRenderAdmission(tracker.snapshot(), warmingEnabledBudgets, "foreground").admitted,
    ).toBe(false);

    // Degraded accounting fails safely
    const freshTracker = new IsolateResourceTracker();
    freshTracker.markDegraded(true);
    expect(
      evaluateRenderAdmission(freshTracker.snapshot(), warmingEnabledBudgets, "foreground").admitted,
    ).toBe(false);
  });
});
