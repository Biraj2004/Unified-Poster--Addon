export function getEdgeCache(): Cache | undefined {
  try {
    const storage =
      typeof caches !== "undefined"
        ? (caches as CacheStorage & { default?: Cache })
        : undefined;
    return storage?.default;
  } catch {
    return undefined;
  }
}

export async function readEdgeCache(cacheKeyUrl: string): Promise<Response | undefined> {
  const cache = getEdgeCache();
  if (!cache) return undefined;
  try {
    return await cache.match(new Request(cacheKeyUrl));
  } catch {
    return undefined;
  }
}

export function writeEdgeCache(
  cacheKeyUrl: string,
  response: Response,
  ctx?: ExecutionContext,
): void {
  const cache = getEdgeCache();
  if (!cache) return;
  const writePromise = cache.put(new Request(cacheKeyUrl), response.clone()).catch(() => undefined);
  if (ctx) ctx.waitUntil(writePromise);
}
