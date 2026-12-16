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
  } = {},
): UrlTemplateBundle {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const prefix = options.sealedToken ? `/${options.sealedToken}` : "";
  const extra = options.queryParams?.toString();
  const suffix = extra ? `&${extra}` : "";

  return {
    unifiedMetaTemplate: `${cleanOrigin}${prefix}/poster?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&shape={shape}${suffix}`,
    aiometadataTemplate: `${cleanOrigin}${prefix}/poster?tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&stremio_id={id}&type={type}&shape={shape}&placeholder=1${suffix}`,
    nuvioTemplate: `${cleanOrigin}${prefix}/poster?tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&stremio_id={id}&type={type}&shape={shape}&placeholder=1${suffix}`,
    standaloneLogoTemplate: `${cleanOrigin}${prefix}/logo?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}${suffix}`,
    episodeThumbnailTemplate: `${cleanOrigin}${prefix}/thumbnail?id={id}&tmdb_id={tmdb_id?}&imdb_id={imdb_id?}&type={type}&season={season}&episode={episode}${suffix}`,
  };
}
