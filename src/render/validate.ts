import { matchesRasterMagic } from "./images.ts";

export const MAX_RENDER_BYTES = 4 * 1024 * 1024;

// Exact SHA-256 digests of known external "Unknown Title" placeholder renders (portrait & landscape).
export const KNOWN_PLACEHOLDER_DIGESTS = new Set([
  "c0306e06c9ea97c575c4a46ad9428221cb3479fb6337a412c22d5ccfab5f94c5",
  "775e725d28bb519740beb87649cf9e605aec46e2017e9f927dde55ccf82fa8cf",
]);

export async function sha256Hex(data: BufferSource | string): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface RenderedImageValidation {
  readonly valid: boolean;
  readonly reason?: "empty" | "oversized" | "invalid_magic" | "known_placeholder";
  readonly digest?: string;
}

export async function validateRenderedImage(
  bytes: Uint8Array,
  contentType: string,
  extraPlaceholders?: ReadonlySet<string>,
): Promise<RenderedImageValidation> {
  if (bytes.byteLength === 0) {
    return { valid: false, reason: "empty" };
  }
  if (bytes.byteLength > MAX_RENDER_BYTES) {
    return { valid: false, reason: "oversized" };
  }
  if (!matchesRasterMagic(bytes, contentType)) {
    return { valid: false, reason: "invalid_magic" };
  }
  const digest = await sha256Hex(bytes);
  if (KNOWN_PLACEHOLDER_DIGESTS.has(digest) || extraPlaceholders?.has(digest)) {
    return { valid: false, reason: "known_placeholder", digest };
  }
  return { valid: true, digest };
}
