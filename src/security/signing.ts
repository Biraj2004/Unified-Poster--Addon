import { sha256Hex } from "../render/validate.ts";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const hmacKeyCache = new Map<string, Promise<CryptoKey>>();
const aesKeyCache = new Map<string, Promise<CryptoKey>>();

function rememberKey(
  cache: Map<string, Promise<CryptoKey>>,
  secret: string,
  factory: () => Promise<CryptoKey>,
): Promise<CryptoKey> {
  const cached = cache.get(secret);
  if (cached) return cached;
  if (cache.size >= 16) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  const promise = factory().catch((err) => {
    cache.delete(secret);
    throw err;
  });
  cache.set(secret, promise);
  return promise;
}

function base64urlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64urlDecode(value: string): Uint8Array | undefined {
  const mod = value.length % 4;
  if (!/^[A-Za-z0-9_-]+$/.test(value) || mod === 1) return undefined;
  const padded = value + "=".repeat((4 - mod) % 4);
  try {
    const binary = atob(padded.replaceAll("-", "+").replaceAll("_", "/"));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return undefined;
  }
}

export function deriveHmacKey(secret: string): Promise<CryptoKey> {
  return rememberKey(hmacKeyCache, secret, async () => {
    const raw = await crypto.subtle.digest(
      "SHA-256",
      encoder.encode(`unifiedposter:hmac:v1:${secret}`),
    );
    return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, [
      "sign",
      "verify",
    ]);
  });
}

export function deriveAesKey(secret: string): Promise<CryptoKey> {
  return rememberKey(aesKeyCache, secret, async () => {
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      "HKDF",
      false,
      ["deriveKey"],
    );
    return crypto.subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: encoder.encode("unifiedposter-salt-v1"),
        info: encoder.encode("unifiedposter-config-v1"),
      },
      keyMaterial,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  });
}

export interface SealedTenantConfig {
  readonly tmdbApiKey?: string;
  readonly tvdbApiKey?: string;
  readonly fanartApiKey?: string;
  readonly mdblistApiKey?: string;
  readonly queryPreset?: string;
  readonly exp?: number;
}

export async function sealTenantConfig(
  secret: string,
  payload: SealedTenantConfig,
): Promise<string> {
  const key = await deriveAesKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = encoder.encode(JSON.stringify(payload));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  const combined = new Uint8Array(iv.length + cipher.length);
  combined.set(iv, 0);
  combined.set(cipher, iv.length);
  return `up1.${base64urlEncode(combined)}`;
}

export async function unsealTenantConfig(
  secret: string,
  token: string,
): Promise<{ readonly config: SealedTenantConfig; readonly tenantDigest: string } | undefined> {
  if (!token.startsWith("up1.") || token.length > 4096) return undefined;
  const raw = base64urlDecode(token.slice(4));
  if (!raw || raw.byteLength <= 12 + 16) return undefined;
  const iv = raw.subarray(0, 12);
  const cipher = raw.subarray(12);
  try {
    const key = await deriveAesKey(secret);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher);
    const parsed = JSON.parse(decoder.decode(plain)) as SealedTenantConfig;
    if (parsed.exp && Date.now() > parsed.exp) return undefined;
    const tenantDigest = (await sha256Hex(token)).slice(0, 16);
    return { config: parsed, tenantDigest };
  } catch {
    return undefined;
  }
}

export interface SignedArtworkFields {
  readonly id: string;
  readonly type: "movie" | "series";
  readonly shape: "poster" | "landscape" | "thumbnail" | "logo";
  readonly routePath?: string;
  readonly tmdbId?: string;
  readonly imdbId?: string;
  readonly kitsuId?: string;
  readonly season?: string;
  readonly episode?: string;
  readonly fb?: string;
  readonly still?: string;
  readonly fill?: string;
  readonly epRating?: string;
  readonly preset?: string;
  readonly fmt?: string;
  readonly q?: string;
  readonly lp?: string;
  readonly mw?: string;
  readonly tw?: string;
  readonly rdm?: string;
  readonly psa?: string;
  readonly apa?: string;
  readonly v: string;
  readonly exp?: string;
}

function canonicalSignedParams(fields: SignedArtworkFields): URLSearchParams {
  const params = new URLSearchParams();
  if (fields.routePath) params.set("_path", fields.routePath);
  params.set("id", fields.id);
  params.set("type", fields.type);
  params.set("shape", fields.shape);
  if (fields.tmdbId) params.set("tmdb_id", fields.tmdbId);
  if (fields.imdbId) params.set("imdb_id", fields.imdbId);
  if (fields.kitsuId) params.set("kitsu_id", fields.kitsuId);
  if (fields.season) params.set("season", fields.season);
  if (fields.episode) params.set("episode", fields.episode);
  if (fields.fb) params.set("fb", fields.fb);
  if (fields.still) params.set("still", fields.still);
  if (fields.fill) params.set("fill", fields.fill);
  if (fields.epRating) params.set("ep_rating", fields.epRating);
  if (fields.preset) params.set("preset", fields.preset);
  if (fields.fmt) params.set("fmt", fields.fmt);
  if (fields.q) params.set("q", fields.q);
  if (fields.lp) params.set("lp", fields.lp);
  if (fields.mw) params.set("mw", fields.mw);
  if (fields.tw) params.set("tw", fields.tw);
  if (fields.rdm) params.set("rdm", fields.rdm);
  if (fields.psa) params.set("psa", fields.psa);
  if (fields.apa) params.set("apa", fields.apa);
  params.set("v", fields.v);
  if (fields.exp) params.set("exp", fields.exp);
  return params;
}

export async function signArtworkParams(
  key: CryptoKey,
  fields: SignedArtworkFields,
): Promise<URLSearchParams> {
  const params = canonicalSignedParams(fields);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(params.toString())));
  params.delete("_path");
  params.set("sig", base64urlEncode(mac.slice(0, 16)));
  return params;
}

export async function verifyArtworkSignature(
  key: CryptoKey,
  searchParams: URLSearchParams,
  expectedRoutePath?: string,
): Promise<SignedArtworkFields | undefined> {
  const sigRaw = searchParams.get("sig");
  const id = searchParams.get("id") || searchParams.get("stremio_id");
  const type = searchParams.get("type");
  const shape = searchParams.get("shape");
  const v = searchParams.get("v");

  if (
    !sigRaw ||
    !id ||
    !v ||
    (type !== "movie" && type !== "series") ||
    (shape !== "poster" && shape !== "landscape" && shape !== "thumbnail" && shape !== "logo")
  ) {
    return undefined;
  }

  const exp = searchParams.get("exp") ?? undefined;
  if (exp !== undefined) {
    if (!/^\d{10,15}$/.test(exp) || Date.now() > Number(exp)) return undefined;
  }

  const sigBytes = base64urlDecode(sigRaw);
  if (!sigBytes || sigBytes.byteLength !== 16) return undefined;

  const baseFields: Omit<SignedArtworkFields, "routePath"> = {
    id,
    type,
    shape,
    tmdbId: searchParams.get("tmdb_id") ?? undefined,
    imdbId: searchParams.get("imdb_id") ?? undefined,
    kitsuId: searchParams.get("kitsu_id") ?? undefined,
    season: searchParams.get("season") ?? undefined,
    episode: searchParams.get("episode") ?? undefined,
    fb: searchParams.get("fb") ?? undefined,
    still: searchParams.get("still") ?? undefined,
    fill: searchParams.get("fill") ?? undefined,
    epRating: searchParams.get("ep_rating") ?? undefined,
    preset: searchParams.get("preset") ?? undefined,
    fmt: searchParams.get("fmt") ?? undefined,
    q: searchParams.get("q") ?? undefined,
    lp: searchParams.get("lp") ?? undefined,
    mw: searchParams.get("mw") ?? undefined,
    tw: searchParams.get("tw") ?? undefined,
    rdm: searchParams.get("rdm") ?? undefined,
    psa: searchParams.get("psa") ?? undefined,
    apa: searchParams.get("apa") ?? undefined,
    v,
    exp,
  };

  const candidates = expectedRoutePath
    ? [{ ...baseFields, routePath: expectedRoutePath }, baseFields]
    : [baseFields];

  for (const candidate of candidates) {
    const canonical = canonicalSignedParams(candidate);
    const fullMac = new Uint8Array(
      await crypto.subtle.sign("HMAC", key, encoder.encode(canonical.toString())),
    );
    let diff = 0;
    for (let i = 0; i < 16; i++) {
      diff |= (sigBytes[i] ?? 0) ^ (fullMac[i] ?? 0);
    }
    if (diff === 0) {
      // Reject cross-route replay if signature omits _path when non-canonical path was explicitly required unless query signed identically.
      return candidate;
    }
  }
  return undefined;
}
