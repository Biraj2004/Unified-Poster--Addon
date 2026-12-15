import { describe, expect, it } from "vitest";
import { routeRequest } from "../../src/app.ts";
import {
  deriveHmacKey,
  sealTenantConfig,
  signArtworkParams,
  unsealTenantConfig,
  verifyArtworkSignature,
} from "../../src/security/signing.ts";
import { sanitizeLogValue } from "../../src/shared/logging.ts";

describe("Stage 8 security guards, signing, encryption, and tenant isolation", () => {
  it("seals and unseals AES-256-GCM tenant tokens and rejects tampering or expiry", async () => {
    const secret = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const token = await sealTenantConfig(secret, {
      tmdbApiKey: "tmdb-secret-val",
      tvdbApiKey: "tvdb-secret-val",
      queryPreset: "psa=tvdb&apa=tvdb",
    });
    expect(token.startsWith("up1.")).toBe(true);
    expect(token).not.toContain("tmdb-secret-val");

    const opened = await unsealTenantConfig(secret, token);
    expect(opened?.config.tmdbApiKey).toBe("tmdb-secret-val");
    expect(opened?.tenantDigest.length).toBe(16);

    const tampered = `${token.slice(0, -2)}AA`;
    expect(await unsealTenantConfig(secret, tampered)).toBeUndefined();

    const expired = await sealTenantConfig(secret, {
      tmdbApiKey: "x",
      exp: Date.now() - 1000,
    });
    expect(await unsealTenantConfig(secret, expired)).toBeUndefined();
  });

  it("verifies HMAC-SHA-256 signed artwork URLs and rejects replay/tamper/expired tokens", async () => {
    const key = await deriveHmacKey("signing-secret-xyz");
    const signed = await signArtworkParams(key, {
      id: "tt1375666",
      type: "movie",
      shape: "poster",
      imdbId: "tt1375666",
      v: "r1",
      exp: String(Date.now() + 60_000),
    });

    const verified = await verifyArtworkSignature(key, signed);
    expect(verified?.id).toBe("tt1375666");

    const tampered = new URLSearchParams(signed);
    tampered.set("id", "tt9999999");
    expect(await verifyArtworkSignature(key, tampered)).toBeUndefined();

    const expired = await signArtworkParams(key, {
      id: "tt1375666",
      type: "movie",
      shape: "poster",
      v: "r1",
      exp: String(Date.now() - 5000),
    });
    expect(await verifyArtworkSignature(key, expired)).toBeUndefined();
  });

  it("redacts tokens and API keys in structured logs", () => {
    const safe = sanitizeLogValue(
      "failed /up1.SECRETTOKEN/poster?tmdb_key=ABC&sig=XYZ&api_key=123",
    );
    expect(safe).not.toContain("SECRETTOKEN");
    expect(safe).not.toContain("ABC");
    expect(safe).not.toContain("XYZ");
    expect(safe).not.toContain("123");
  });

  it("rejects oversized URLs, unauthorized diagnostics, cross-origin setup, and rate-limited bursts", async () => {
    const longUrl = `https://poster.example.com/poster?id=${"a".repeat(4200)}`;
    const res414 = await routeRequest(new Request(longUrl), {});
    expect(res414.status).toBe(414);

    const diagUnauth = await routeRequest(
      new Request("https://poster.example.com/api/diagnostics"),
      { ADMIN_TOKEN: "admin-secret" },
    );
    expect(diagUnauth.status).toBe(403);

    const diagAuth = await routeRequest(
      new Request("https://poster.example.com/api/diagnostics", {
        headers: { authorization: "Bearer admin-secret" },
      }),
      { ADMIN_TOKEN: "admin-secret" },
    );
    expect(diagAuth.status).toBe(200);

    const crossOriginSetup = await routeRequest(
      new Request("https://poster.example.com/api/setup", {
        method: "POST",
        headers: { origin: "https://evil.example.com" },
        body: "{}",
      }),
      { POSTER_SIGNING_SECRET: "secret-123" },
    );
    expect(crossOriginSetup.status).toBe(403);

    const rateLimited = await routeRequest(
      new Request("https://poster.example.com/poster?id=tt1375666&type=movie"),
      {
        PUBLIC_ARTWORK_LIMIT: {
          limit: async () => ({ success: false }),
        },
      },
    );
    expect(rateLimited.status).toBe(429);
  });
});
