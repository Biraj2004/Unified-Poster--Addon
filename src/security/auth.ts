const encoder = new TextEncoder();

export async function timingSafeSecretMatch(
  provided: string | undefined | null,
  expected: string | undefined | null,
): Promise<boolean> {
  if (!provided || !expected) return false;
  const a = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(provided)));
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(expected)));
  const subtleWithTiming = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (a: BufferSource, b: BufferSource) => boolean;
  };
  if (typeof subtleWithTiming.timingSafeEqual === "function") {
    return subtleWithTiming.timingSafeEqual(a, b);
  }
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export function extractBearerOrHeaderToken(request: Request): string | undefined {
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token.length > 0 && token.length <= 512) return token;
  }
  const headerToken = request.headers.get("x-admin-token")?.trim();
  if (headerToken && headerToken.length > 0 && headerToken.length <= 512) {
    return headerToken;
  }
  return undefined;
}
