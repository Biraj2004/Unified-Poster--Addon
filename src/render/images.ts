import type { OutputFormat } from "../config/defaults.ts";

export interface ImageOverlayInput {
  readonly bytes: Uint8Array;
  readonly width?: number;
  readonly height?: number;
  readonly fit?: "contain" | "cover" | "scale-down" | "crop" | "pad";
  readonly top?: number;
  readonly left?: number;
  readonly bottom?: number;
  readonly right?: number;
  readonly opacity?: number;
}

export interface TextOverlayInput {
  readonly text: string;
  readonly color?: string;
  readonly size?: number;
  readonly top?: number;
  readonly left?: number;
  readonly bottom?: number;
  readonly right?: number;
  readonly opacity?: number;
}

export interface RenderImageRequest {
  readonly baseBytes: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly fit?: "cover" | "contain" | "scale-down" | "crop" | "pad";
  readonly gravity?: "auto" | "face" | "center" | "top" | "bottom";
  readonly format: OutputFormat;
  readonly quality: number;
  readonly overlays?: readonly ImageOverlayInput[];
  readonly texts?: readonly TextOverlayInput[];
}

export interface RenderImageResult {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly estimatedTransforms: number;
  readonly textRendered: boolean;
}

export function bytesToReadableStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

export function matchesRasterMagic(bytes: Uint8Array, contentType: string): boolean {
  const sig = (offset: number, expected: string): boolean => {
    if (bytes.byteLength < offset + expected.length) return false;
    for (let i = 0; i < expected.length; i++) {
      if (bytes[offset + i] !== expected.charCodeAt(i)) return false;
    }
    return true;
  };
  const normalized = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  switch (normalized) {
    case "image/webp":
      return sig(0, "RIFF") && sig(8, "WEBP");
    case "image/png":
      return sig(0, "\x89PNG\r\n\x1a\n");
    case "image/jpeg":
    case "image/jpg":
      return bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/avif":
      return sig(4, "ftyp");
    default:
      return false;
  }
}

export function estimateTransformUnits(req: RenderImageRequest): number {
  // Conservative accounting until live Cloudflare billing telemetry confirms
  // whether nested draw chains count as 1 transformation or 1 + N sub-inputs.
  const overlayUnits = req.overlays?.length ?? 0;
  const textUnits = req.texts?.length ?? 0;
  return 1 + overlayUnits + textUnits;
}

function buildOverlayPosition(item: {
  top?: number;
  left?: number;
  bottom?: number;
  right?: number;
  opacity?: number;
}): ImageDrawOptions {
  const pos: ImageDrawOptions = {};
  if (item.top !== undefined) pos.top = Math.round(item.top);
  else if (item.bottom !== undefined) pos.bottom = Math.round(item.bottom);
  if (item.left !== undefined) pos.left = Math.round(item.left);
  else if (item.right !== undefined) pos.right = Math.round(item.right);
  if (item.opacity !== undefined) pos.opacity = item.opacity;
  return pos;
}

export interface ImageInfoSummary {
  readonly format: string;
  readonly width?: number;
  readonly height?: number;
  readonly fileSize?: number;
}

export async function getImageInfo(
  images: ImagesBinding,
  bytes: Uint8Array,
): Promise<ImageInfoSummary | undefined> {
  if (typeof images.info !== "function") return undefined;
  const info = await images.info(bytesToReadableStream(bytes));
  return {
    format: info.format,
    width: "width" in info ? info.width : undefined,
    height: "height" in info ? info.height : undefined,
    fileSize: "fileSize" in info ? info.fileSize : undefined,
  };
}

export async function renderWithCloudflareImages(
  images: ImagesBinding,
  req: RenderImageRequest,
): Promise<RenderImageResult> {
  let chain = images.input(bytesToReadableStream(req.baseBytes)).transform({
    width: req.width,
    height: req.height,
    fit: req.fit ?? "cover",
    gravity: req.gravity ?? "auto",
  });

  if (req.overlays) {
    for (const overlay of req.overlays) {
      let overlayInput = images.input(bytesToReadableStream(overlay.bytes));
      if (overlay.width || overlay.height) {
        overlayInput = overlayInput.transform({
          ...(overlay.width ? { width: overlay.width } : {}),
          ...(overlay.height ? { height: overlay.height } : {}),
          fit: overlay.fit ?? "contain",
        });
      }
      chain = chain.draw(overlayInput, buildOverlayPosition(overlay));
    }
  }

  let textRendered = false;
  if (req.texts && req.texts.length > 0) {
    const maybeTextCapable = images as ImagesBinding & {
      text?: (
        content: string,
        options?: { font?: { url: string }; color?: string; size?: number },
      ) => ImageTransformer;
    };
    if (typeof maybeTextCapable.text === "function") {
      try {
        for (const t of req.texts) {
          const textHandle = maybeTextCapable.text(t.text, {
            color: t.color ?? "#FFFFFF",
            size: t.size ?? 24,
          });
          chain = chain.draw(textHandle, buildOverlayPosition(t));
        }
        textRendered = true;
      } catch {
        // Cloudflare production text() may require a hosted font URL; degrade cleanly without failing artwork.
        textRendered = false;
      }
    }
  }

  const outputOptions: ImageOutputOptions =
    req.format === "image/png"
      ? { format: "image/png" }
      : { format: req.format, quality: req.quality };

  const result = await chain.output(outputOptions);
  const response = result.response();
  const contentType = response.headers.get("content-type") ?? req.format;
  const bytes = new Uint8Array(await response.arrayBuffer());

  return {
    bytes,
    contentType,
    estimatedTransforms: estimateTransformUnits(req),
    textRendered,
  };
}
