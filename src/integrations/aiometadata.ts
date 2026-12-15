import { buildIntegrationTemplates } from "./templates.ts";

export function formatAioMetadataSetupSnippet(origin: string, sealedToken?: string): {
  readonly posterUrlTemplate: string;
  readonly placeholdersUsed: readonly string[];
  readonly notes: string;
} {
  const templates = buildIntegrationTemplates(origin, { sealedToken });
  return {
    posterUrlTemplate: templates.aiometadataTemplate,
    placeholdersUsed: ["{tmdb_id?}", "{imdb_id?}", "{id}", "{type}", "{shape}"],
    notes:
      "Uses optional {tmdb_id?} and {imdb_id?} plus {id} so anime native IDs (kitsu:/anilist:) and regular IMDb/TMDB titles all resolve without dropping items.",
  };
}
