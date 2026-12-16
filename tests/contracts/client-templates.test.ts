import { describe, expect, it } from "vitest";
import { routeRequest } from "../../src/app.ts";
import { formatAioMetadataSetupSnippet } from "../../src/integrations/aiometadata.ts";
import { buildIntegrationTemplates } from "../../src/integrations/templates.ts";
import { parseIntegrationIdentityParams } from "../../src/integrations/unifiedmeta.ts";

describe("Stage 8 client and integration contracts", () => {
  it("emits valid UnifiedMeta, AIOMetadata, Nuvio, logo, and thumbnail URL templates without secrets", () => {
    const templates = buildIntegrationTemplates("https://artwork.example.com", {
      sealedToken: "up1.abc123",
    });
    expect(templates.unifiedMetaTemplate).toContain("{id}");
    expect(templates.unifiedMetaTemplate).toContain("{tmdb_id?}");
    expect(templates.unifiedMetaTemplate).toContain("{imdb_id?}");
    expect(templates.unifiedMetaTemplate).toContain("{shape}");
    expect(templates.unifiedMetaTemplate).not.toContain("placeholder=1");
    expect(templates.aiometadataTemplate).toContain("{stremio_id}".replace("stremio_id", "id"));
    expect(templates.aiometadataTemplate).not.toContain("placeholder=1");
    expect(templates.nuvioTemplate).not.toContain("placeholder=1");
    expect(templates.standaloneLogoTemplate).toContain("/logo?");

    const withPlaceholder = buildIntegrationTemplates("https://artwork.example.com", {
      includePlaceholder: true,
    });
    expect(withPlaceholder.aiometadataTemplate).toContain("placeholder=1");
    expect(withPlaceholder.nuvioTemplate).toContain("placeholder=1");
    expect(templates.episodeThumbnailTemplate).toContain("/thumbnail?");

    const aio = formatAioMetadataSetupSnippet("https://artwork.example.com");
    expect(aio.placeholdersUsed).toContain("{shape}");
  });

  it("preserves exact native IDs without modifying playback IDs", () => {
    const kitsu = parseIntegrationIdentityParams(
      new URLSearchParams("id=kitsu:43078&type=series&shape=poster"),
    );
    expect(kitsu?.nativeNamespace).toBe("kitsu");
    expect(kitsu?.nativeId).toBe("43078");
    expect(kitsu?.isAnime).toBe(true);

    const imdb = parseIntegrationIdentityParams(
      new URLSearchParams("id=tt0903747&type=series&tmdb_id=1396"),
    );
    expect(imdb?.externalIds.imdbId).toBe("tt0903747");
    expect(imdb?.externalIds.tmdbTvId).toBe(1396);
  });

  it("returns HTTP 400 for shape=square so Nuvio/UnifiedMeta retain native square art", async () => {
    const res = await routeRequest(
      new Request("https://artwork.example.com/poster?id=tt1375666&type=movie&shape=square"),
      {},
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toBe("unsupported_shape");
  });

  it("seals user keys via same-origin /api/setup without exposing keys in templates", async () => {
    const res = await routeRequest(
      new Request("https://artwork.example.com/api/setup", {
        method: "POST",
        headers: {
          origin: "https://artwork.example.com",
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          tmdbApiKey: "my-tmdb-secret",
          queryPreset: "psa=tvdb&apa=tvdb",
        }),
      }),
      { POSTER_SIGNING_SECRET: "setup-secret-64" },
    );
    expect(res.status).toBe(201);
    const json = (await res.json()) as {
      ok: boolean;
      templates: { unifiedMetaTemplate: string };
    };
    expect(json.ok).toBe(true);
    expect(json.templates.unifiedMetaTemplate).toContain("/up1.");
    expect(json.templates.unifiedMetaTemplate).not.toContain("my-tmdb-secret");
  });
});
