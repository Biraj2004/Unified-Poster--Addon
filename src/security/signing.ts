import { sha256Hex } from "../render/validate.ts";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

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

export async function deriveHmacKey(secret: string): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(`unifiedposter:hmac:v1:${secret}`),
  );
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

export async function deriveAesKey(secret: string): Promise<CryptoKey> {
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
  readonly tmdbId?: string;
  readonly imdbId?: string;
  readonly kitsuId?: string;
  readonly season?: string;
  readonly fb?: string;
  readonly v: string;
  readonly exp?: string;
}

function canonicalSignedParams(fields: SignedArtworkFields): URLSearchParams {
  const params = new URLSearchParams();
  params.set("id", fields.id);
  params.set("type", fields.type);
  params.set("shape", fields.shape);
  if (fields.tmdbId) params.set("tmdb_id", fields.tmdbId);
  if (fields.imdbId) params.set("imdb_id", fields.imdbId);
  if (fields.kitsuId) params.set("kitsu_id", fields.kitsuId);
  if (fields.season) params.set("season", fields.season);
  if (fields.fb) params.set("fb", fields.fb);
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
  params.set("sig", base64urlEncode(mac.slice(0, 16)));
  return params;
}

export async function verifyArtworkSignature(
  key: CryptoKey,
  searchParams: URLSearchParams,
): Promise<SignedArtworkFields | undefined> {
  const sigRaw = searchParams.get("sig");
  const id = searchParams.get("id");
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

  const fields: SignedArtworkFields = {
    id,
    type,
    shape,
    tmdbId: searchParams.get("tmdb_id") ?? undefined,
    imdbId: searchParams.get("imdb_id") ?? undefined,
    kitsuId: searchParams.get("kitsu_id") ?? undefined,
    season: searchParams.get("season") ?? undefined,
    fb: searchParams.get("fb") ?? undefined,
    v,
    exp,
  };

  const canonical = canonicalSignedParams(fields);
  const fullMac = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(canonical.toString())),
  );
  let diff = 0;
  for (let i = 0; i < 16; i++) {
    diff |= (sigBytes[i] ?? 0) ^ (fullMac[i] ?? 0);
  }
  return diff === 0 ? fields : undefined;
}
