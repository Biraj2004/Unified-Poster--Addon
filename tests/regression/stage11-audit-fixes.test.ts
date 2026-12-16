import { describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  WorkerEntrypoint: class {
    env: unknown;
    ctx: unknown;
  },
}));

import workerEntrypoint from "../../src/index.ts";
import { routeRequest } from "../../src/app.ts";
import { handleArtworkRequest } from "../../src/routes/artwork.ts";
import { handleSearchRequest } from "../../src/routes/search.ts";
import { shouldSkipRegeneration, getFreshnessPolicy } from "../../src/cache/refresh.ts";
import { validateMappingCandidate } from "../../src/identity/validate.ts";
import { resolveBaseIdentity } from "../../src/identity/resolve.ts";
import { normalizeLogoPriority, normalizeShape } from "../../src/config/normalize.ts";
import { __resetTvdbTokenCacheForTest, fetchTvdbArtwork } from "../../src/providers/tvdb.ts";
import { deriveHmacKey, signArtworkParams, verifyArtworkSignature } from "../../src/security/signing.ts";

describe("Stage 11 independent audit fixes", () => {
  it("isolates TVDB bearer tokens per API key across tenants", async () => {
    __resetTvdbTokenCacheForTest();
    const seenAuthHeaders: string[] = [];
    const mockFetch = async (url: URL, init: RequestInit) => {
      if (url.pathname.endsWith("/login")) {
        const body = JSON.parse(String(init.body)) as { apikey: string };
        return Response.json({ data: { token: `jwt-for-${body.apikey}` } });
      }
      const headers = new Headers(init.headers);
      seenAuthHeaders.push(headers.get("authorization") ?? "");
      return Response.json({ data: { name: "Test", artworks: [] } });
    };

    await fetchTvdbArtwork(mockFetch, "tenant-key-A", 74796, "series");
    await fetchTvdbArtwork(mockFetch, "tenant-key-B", 74796, "series");

    expect(seenAuthHeaders).toEqual(["Bearer jwt-for-tenant-key-A", "Bearer jwt-for-tenant-key-B"]);
  });

  it("blocks unauthenticated ?fb= open redirects and SSRF to non-allowlisted hosts", async () => {
    let fetchedUntrusted = false;
    const mockFetch = async (url: URL) => {
      if (url.hostname === "attacker.example") fetchedUntrusted = true;
      return new Response("no", { status: 404 });
    };

    const res = await handleArtworkRequest(
      new Request("https://poster.example.com/poster?id=tt1375666&type=movie&fb=https%3A%2F%2Fattacker.example%2Fssrf.png"),
      new URL("https://poster.example.com/poster?id=tt1375666&type=movie&fb=https%3A%2F%2Fattacker.example%2Fssrf.png"),
      { env: {}, fetchFn: mockFetch, credentials: {} },
    );

    expect(fetchedUntrusted).toBe(false);
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
  });

  it("rejects tampering of render/rating/thumbnail parameters on HMAC-signed URLs", async () => {
    const key = await deriveHmacKey("signing-secret-xyz");
    const signed = await signArtworkParams(key, {
      id: "tt1375666",
      type: "movie",
      shape: "poster",
      routePath: "/poster",
      preset: "standard",
      mw: "lb:.99,tk:.01",
      v: "r1",
    });

    expect(await verifyArtworkSignature(key, signed, "/poster")).toBeDefined();

    const tamperedPreset = new URLSearchParams(signed);
    tamperedPreset.set("preset", "large");
    expect(await verifyArtworkSignature(key, tamperedPreset, "/poster")).toBeUndefined();

    const tamperedWeights = new URLSearchParams(signed);
    tamperedWeights.set("mw", "imdb:1");
    expect(await verifyArtworkSignature(key, tamperedWeights, "/poster")).toBeUndefined();
  });

  it("handles shape=regular, shape=wide, shape=square, empty id= with stremio_id=, and ?shape=logo parity", async () => {
    expect(normalizeShape("regular")).toBe("poster");
    expect(normalizeShape("wide")).toBe("landscape");
    expect(normalizeShape("{shape}")).toBe("poster");
    expect(normalizeShape("square")).toBeNull();

    expect(normalizeLogoPriority("native,text,english,original")).toEqual([
      "native",
      "english",
      "original",
    ]);

    const emptyIdFallback = await routeRequest(
      new Request("https://poster.example.com/logo?id=&stremio_id=tt1375666&type=movie"),
      {},
    );
    // Missing provider creds yields 404 logo_unavailable rather than 400 missing_identity.
    expect(emptyIdFallback.status).toBe(404);

    const shapeLogo = await routeRequest(
      new Request("https://poster.example.com/poster?id=tt1375666&type=movie&shape=logo"),
      {},
    );
    expect(shapeLogo.status).toBe(404);
    const body = (await shapeLogo.json()) as { error?: string };
    expect(body.error).toBe("logo_unavailable");
  });

  it("preserves rated poster R2 hits on L1 misses, shortens upcoming-release TTL, and skips year waiver when parent ID mismatches", () => {
    const upcoming = getFreshnessPolicy("poster", { isRecentOrUpcoming: true });
    expect(upcoming.edgeMaxAgeSec).toBe(3_600);
    expect(upcoming.r2MaxAgeMs).toBe(12 * 3_600_000);

    expect(
      shouldSkipRegeneration(
        { createdAtMs: Date.now(), visibleRating: "8.4", sourceFingerprint: "https://img.example/a.jpg" },
        {},
        86_400_000,
      ),
    ).toBe(true);

    const liveAction = resolveBaseIdentity({ id: "tmdb:197074", type: "series" })!;
    expect(
      validateMappingCandidate(liveAction, {
        source: "kitsu",
        mediaType: "series",
        isAnime: true,
        releaseYear: 2022,
      }).reason,
    ).toBe("anime_live_action_conflict");

    const tybw = resolveBaseIdentity({
      id: "kitsu:43078",
      type: "anime",
      season: 17,
      tvdbId: "74796",
      releaseYear: 2022,
    })!;
    expect(
      validateMappingCandidate(tybw, {
        source: "kitsu",
        mediaType: "series",
        isAnime: true,
        tvdbId: 99999,
        tvdbSeason: 17,
        releaseYear: 2004,
      }).reason,
    ).toBe("tvdb_conflict");
  });

  it("routes public canonical artwork to ArtworkCacheTier while keeping up1. isolated", async () => {
    const tierCalls: string[] = [];
    const mockCtx = {
      exports: {
        ArtworkCacheTier: {
          async fetch(req: Request) {
            tierCalls.push(req.url);
            return new Response("ok", { status: 200 });
          },
        },
      },
      waitUntil() {},
    } as unknown as ExecutionContext;

    await workerEntrypoint.fetch(
      new Request("https://poster.example.com/poster?type=movie&id=tt1375666"),
      {} as Env,
      mockCtx,
    );
    expect(tierCalls.length).toBe(1);
    // Canonical query order normalized (?id before ?type).
    expect(tierCalls[0]).toBe("https://poster.example.com/poster?id=tt1375666&type=movie");

    const tenantRes = await workerEntrypoint.fetch(
      new Request("https://poster.example.com/up1.badtoken/poster?id=tt1375666&type=movie"),
      { POSTER_SIGNING_SECRET: "signing-secret-xyz" } as unknown as Env,
      mockCtx,
    );
    expect(tierCalls.length).toBe(1);
    expect(tenantRes.status).toBe(403);
  });

  it("returns 304 Not Modified on matching If-None-Match ETag for R2 cache hits (5G/Wi-Fi revalidation)", async () => {
    const mockBucket = {
      async get() {
        return {
          httpEtag: '"r2-etag-5g"',
          size: 4,
          uploaded: new Date(),
          httpMetadata: { contentType: "image/webp" },
          customMetadata: { contentType: "image/webp", createdAtMs: String(Date.now()) },
          body: new ReadableStream({
            start(c) {
              c.enqueue(new Uint8Array([0x52, 0x49, 0x46, 0x46]));
              c.close();
            },
          }),
        };
      },
    } as unknown as R2Bucket;

    const url = new URL("https://poster.example.com/poster?id=tt1375666&type=movie");
    const res304 = await handleArtworkRequest(
      new Request(url, { headers: { "if-none-match": '"r2-etag-5g"' } }),
      url,
      { env: { ARTWORK_BUCKET: mockBucket }, fetchFn: async () => new Response("unused", { status: 500 }), credentials: {} },
    );

    expect(res304.status).toBe(304);
    expect(res304.headers.get("etag")).toBe('"r2-etag-5g"');
    expect(res304.headers.get("x-unifiedposter-cache")).toBe("R2_HIT_304");
  });

  it("handles /api/search cleanly for TMDB + Kitsu and rejects empty queries", async () => {
    const badRes = await handleSearchRequest(
      new Request("https://poster.example.com/api/search?q="),
      new URL("https://poster.example.com/api/search?q="),
      { env: {}, fetchFn: async () => new Response("unused", { status: 500 }) },
    );
    expect(badRes.status).toBe(400);

    const okRes = await handleSearchRequest(
      new Request("https://poster.example.com/api/search?q=bleach", {
        headers: { "x-tmdb-key": "user-tmdb-test" },
      }),
      new URL("https://poster.example.com/api/search?q=bleach"),
      {
        env: {},
        fetchFn: async (url) => {
          if (url.hostname === "api.themoviedb.org") {
            return Response.json({
              results: [
                {
                  id: 30984,
                  media_type: "tv",
                  name: "Bleach",
                  first_air_date: "2004-10-05",
                  poster_path: "/bleach.jpg",
                  genre_ids: [16],
                },
              ],
            });
          }
          if (url.hostname === "kitsu.io") {
            return Response.json({
              data: [
                {
                  id: "43078",
                  attributes: {
                    canonicalTitle: "Bleach: Thousand-Year Blood War",
                    subtype: "TV",
                    startDate: "2022-10-11",
                    posterImage: { small: "https://media.kitsu.app/tybw.jpg" },
                  },
                },
              ],
            });
          }
          return new Response("not found", { status: 404 });
        },
      },
    );
    expect(okRes.status).toBe(200);
    const data = (await okRes.json()) as { ok: boolean; results: Array<{ id: string }> };
    expect(data.ok).toBe(true);
    expect(data.results.some((r) => r.id === "tmdb:30984")).toBe(true);
    expect(data.results.some((r) => r.id === "kitsu:43078")).toBe(true);
  });

  it("returns crisp raster PNG when ?placeholder=1 on artwork_unavailable while keeping 404 default for UnifiedMeta", async () => {
    const notFoundFetch = async () => new Response("nope", { status: 404 });

    const defaultRes = await handleArtworkRequest(
      new Request("https://poster.example.com/poster?id=tt1375666&type=movie&shape=poster"),
      new URL("https://poster.example.com/poster?id=tt1375666&type=movie&shape=poster"),
      { env: {}, fetchFn: notFoundFetch, credentials: {} },
    );
    expect(defaultRes.status).toBe(404);

    const placeholderRes = await handleArtworkRequest(
      new Request("https://poster.example.com/poster?id=tt1375666&type=movie&shape=poster&placeholder=1"),
      new URL("https://poster.example.com/poster?id=tt1375666&type=movie&shape=poster&placeholder=1"),
      { env: {}, fetchFn: notFoundFetch, credentials: {} },
    );
    expect(placeholderRes.status).toBe(200);
    expect(placeholderRes.headers.get("content-type")).toBe("image/png");
    expect(placeholderRes.headers.get("x-unifiedposter-cache")).toBe("PLACEHOLDER");
    const pngBytes = new Uint8Array(await placeholderRes.arrayBuffer());
    expect(pngBytes.slice(0, 4)).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  });

  it("enforces full private Worker lockdown under REQUIRE_SIGNED_PUBLIC_URLS=true while allowing admin up1. preset sealing", async () => {
    const lockedEnv = {
      REQUIRE_SIGNED_PUBLIC_URLS: "true",
      ADMIN_TOKEN: "admin-secret-lock-64",
      POSTER_SIGNING_SECRET: "signing-secret-lock-64",
      TMDB_API_KEY: "server-tmdb-secret",
    };

    const unauthPoster = await routeRequest(
      new Request("https://poster.example.com/poster?id=tt1375666&type=movie"),
      lockedEnv,
    );
    expect(unauthPoster.status).toBe(403);
    expect(((await unauthPoster.json()) as { error: string }).error).toBe("signature_required");

    const unauthSearch = await routeRequest(
      new Request("https://poster.example.com/api/search?q=conan"),
      lockedEnv,
    );
    expect(unauthSearch.status).toBe(403);
    expect(((await unauthSearch.json()) as { error: string }).error).toBe("search_locked");

    const unauthSetup = await routeRequest(
      new Request("https://poster.example.com/api/setup", {
        method: "POST",
        headers: { origin: "https://poster.example.com", "content-type": "application/json" },
        body: JSON.stringify({ queryPreset: "psa=tvdb" }),
      }),
      lockedEnv,
    );
    expect(unauthSetup.status).toBe(403);
    expect(((await unauthSetup.json()) as { error: string }).error).toBe("setup_locked");

    const adminSetup = await routeRequest(
      new Request("https://poster.example.com/api/setup", {
        method: "POST",
        headers: {
          origin: "https://poster.example.com",
          "content-type": "application/json",
          "x-admin-token": "admin-secret-lock-64",
        },
        body: JSON.stringify({ queryPreset: "psa=tvdb&apa=tvdb" }),
      }),
      lockedEnv,
    );
    expect(adminSetup.status).toBe(201);
    const body = (await adminSetup.json()) as { ok: boolean; templates: { unifiedMetaTemplate: string } };
    expect(body.ok).toBe(true);
    expect(body.templates.unifiedMetaTemplate).toContain("/up1.");
  });
});
