export interface UrlTemplateBundle {
  readonly unifiedMetaTemplate: string;
  readonly aiometadataTemplate: string;
  readonly nuvioTemplate: string;
  readonly standaloneLogoTemplate: string;
  readonly episodeThumbnailTemplate: string;
}

export function buildIntegrationTemplates(
  origin: string,
  options: {
    readonly sealedToken?: string;
    readonly queryParams?: URLSearchParams;
    readonly includePlaceholder?: boolean;
  } = {},
): UrlTemplateBundle {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const prefix = options.sealedToken ? `/${options.sealedToken}` : "";
  const extra = options.queryParams?.toString();
  const suffix = extra ? `&${extra}` : "";
  const ph = options.includePlaceholder ? "&placeholder=1" : "";

  return {
    unifiedMetaTemplate: `${cleanOrigin}${prefix}/poster?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&shape={shape}${suffix}`,
    aiometadataTemplate: `${cleanOrigin}${prefix}/poster?tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&stremio_id={id}&type={type}&shape={shape}${ph}${suffix}`,
    nuvioTemplate: `${cleanOrigin}${prefix}/poster?tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&stremio_id={id}&type={type}&shape={shape}${ph}${suffix}`,
    standaloneLogoTemplate: `${cleanOrigin}${prefix}/logo?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}${suffix}`,
    episodeThumbnailTemplate: `${cleanOrigin}${prefix}/thumbnail?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&season={season}&episode={episode}${suffix}`,
  };
}
