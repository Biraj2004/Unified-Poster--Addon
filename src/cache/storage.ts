export interface StoredArtworkObject {
  readonly body: ReadableStream<Uint8Array> | Uint8Array | null;
  readonly bytes?: Uint8Array;
  readonly size: number;
  readonly contentType: string;
  readonly etag: string;
  readonly createdAtMs: number;
  readonly sourceFingerprint?: string;
  readonly visibleRating?: string;
}

export interface StoreArtworkOptions {
  readonly contentType: string;
  readonly cacheControl: string;
  readonly sourceFingerprint?: string;
  readonly visibleRating?: string;
  readonly writeLkg?: boolean;
  readonly lkgKey?: string;
}

export async function readR2Artwork(
  bucket: R2Bucket | undefined,
  key: string,
  options: { readonly headOnly?: boolean } = {},
): Promise<StoredArtworkObject | undefined> {
  if (!bucket) return undefined;
  try {
    if (options.headOnly) {
      const head = await bucket.head(key);
      if (!head || head.size === 0) return undefined;
      const meta = head.customMetadata ?? {};
      const createdAtMs = meta.createdAtMs ? Number(meta.createdAtMs) : head.uploaded.getTime();
      return {
        body: null,
        size: head.size,
        contentType: head.httpMetadata?.contentType ?? meta.contentType ?? "image/webp",
        etag: head.httpEtag,
        createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : Date.now(),
        sourceFingerprint: meta.sourceFingerprint,
        visibleRating: meta.visibleRating,
      };
    }

    const obj = await bucket.get(key);
    if (!obj) return undefined;
    if (typeof obj.size === "number" && obj.size === 0) return undefined;
    const meta = obj.customMetadata ?? {};
    const createdAtMs = meta.createdAtMs ? Number(meta.createdAtMs) : obj.uploaded.getTime();
    const contentType = obj.httpMetadata?.contentType ?? meta.contentType ?? "image/webp";

    if (obj.body) {
      return {
        body: obj.body,
        size: obj.size,
        contentType,
        etag: obj.httpEtag,
        createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : Date.now(),
        sourceFingerprint: meta.sourceFingerprint,
        visibleRating: meta.visibleRating,
      };
    }

    const buf = new Uint8Array(await obj.arrayBuffer());
    if (buf.byteLength === 0) return undefined;
    return {
      body: buf,
      bytes: buf,
      size: buf.byteLength,
      contentType,
      etag: obj.httpEtag,
      createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : Date.now(),
      sourceFingerprint: meta.sourceFingerprint,
      visibleRating: meta.visibleRating,
    };
  } catch {
    return undefined;
  }
}

export async function writeR2Artwork(
  bucket: R2Bucket | undefined,
  key: string,
  bytes: Uint8Array,
  options: StoreArtworkOptions,
): Promise<{ readonly writes: number }> {
  if (!bucket || bytes.byteLength === 0) return { writes: 0 };
  const customMetadata: Record<string, string> = {
    contentType: options.contentType,
    createdAtMs: String(Date.now()),
  };
  if (options.sourceFingerprint) customMetadata.sourceFingerprint = options.sourceFingerprint;
  if (options.visibleRating) customMetadata.visibleRating = options.visibleRating;

  let writes = 0;
  try {
    await bucket.put(key, bytes, {
      httpMetadata: {
        contentType: options.contentType,
        cacheControl: options.cacheControl,
      },
      customMetadata,
    });
    writes += 1;

    if (options.writeLkg && options.lkgKey) {
      await bucket.put(options.lkgKey, bytes, {
        httpMetadata: {
          contentType: options.contentType,
          cacheControl: "public, max-age=3600",
        },
        customMetadata,
      });
      writes += 1;
    }
  } catch {
    // Storage failures never break the live response once rendered.
  }
  return { writes };
}

export async function purgeExpiredPreviewObjects(
  bucket: R2Bucket | undefined,
  maxAgeMs: number,
  limit = 100,
): Promise<number> {
  if (!bucket) return 0;
  const listed = await bucket.list({ prefix: "preview/", limit });
  const now = Date.now();
  const expiredKeys = listed.objects
    .filter((obj) => now - obj.uploaded.getTime() > maxAgeMs)
    .map((obj) => obj.key);
  if (expiredKeys.length === 0) return 0;
  await bucket.delete(expiredKeys);
  return expiredKeys.length;
}
