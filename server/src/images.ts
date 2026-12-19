import sharp from "sharp";

/** Photos in chats. The browser shrinks them before sending, so they arrive small (under IMAGE_MAX). */

export const IMAGE_MAX = 200 * 1024;
/** Browsers shrink photos to 1600 px. A tiny file can claim to be huge, and opening it would use up all memory. */
export const MAX_PIXELS = 2048 * 2048;
/** What a photo message says wherever only text fits: saved chats, reports, quotes, friend list previews. */
export const PHOTO_TEXT = "📷 Photo";

export interface Image {
  data: Buffer;
  type: "image/jpeg" | "image/webp";
  w: number;
  h: number;
}

/** Only JPEG and WebP, recognised by their first bytes rather than by what the client claims. */
function typeOf(b: Buffer): Image["type"] | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP")
    return "image/webp";
  return null;
}

const side = (n: unknown) => (Number.isInteger(n) && (n as number) > 0 && (n as number) <= 4096 ? (n as number) : null);

/** Checks a photo a client sent. Returns it, or why it can't be sent. */
export function readImage(raw: unknown): Image | "too_big" | "bad_image" {
  const { data, w, h } = (raw ?? {}) as Record<string, unknown>;
  const buf = Buffer.isBuffer(data) ? data : data instanceof ArrayBuffer ? Buffer.from(data) : null;
  if (!buf || !buf.length) return "bad_image";
  if (buf.length > IMAGE_MAX) return "too_big";
  const type = typeOf(buf);
  const width = side(w);
  const height = side(h);
  if (!type || !width || !height) return "bad_image";
  return { data: buf, type, w: width, h: height };
}

/**
 * The same photo as a WebP, with its real size. Browsers that can't make WebP (Safari) send a JPEG: that's converted.
 * One that's already WebP is kept as it is, so it doesn't lose quality twice. Fails if it isn't really a photo.
 */
export async function asWebp(image: Image): Promise<Image> {
  const photo = sharp(image.data, { limitInputPixels: MAX_PIXELS });
  if (image.type === "image/webp") {
    const { width, height } = await photo.metadata();
    return { ...image, w: width, h: height };
  }
  const { data, info } = await photo.rotate().webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
  return { data, type: "image/webp", w: info.width, h: info.height };
}
