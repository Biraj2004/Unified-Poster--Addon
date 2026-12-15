export interface ArtworkLogEvent {
  readonly event: string;
  readonly shape?: string;
  readonly cache?: string;
  readonly provider?: string;
  readonly confidence?: string;
  readonly fallbackReason?: string;
  readonly logoOutcome?: string;
  readonly durationMs?: number;
  readonly bytes?: number;
  readonly transforms?: number;
  readonly status?: number;
}

export function sanitizeLogValue(value: string): string {
  return value
    .replace(/up1\.[A-Za-z0-9_-]+/g, "up1.[REDACTED]")
    .replace(/u2\.[A-Za-z0-9_-]+/g, "u2.[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(
      /([?&](?:api_key|apikey|tmdb_key|mdblist_key|tvdb_key|fanart_key|access_token|secret|password|authorization|sig|signature|token|key)=)[^&\s]+/gi,
      "$1[REDACTED]",
    );
}

export function logArtworkEvent(entry: ArtworkLogEvent): void {
  const sanitized = {
    ts: new Date().toISOString(),
    ...entry,
    ...(entry.fallbackReason ? { fallbackReason: sanitizeLogValue(entry.fallbackReason) } : {}),
  };
  console.log(JSON.stringify(sanitized));
}
