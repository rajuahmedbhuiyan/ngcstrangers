import { createHash, randomBytes } from "node:crypto";
import sharp from "sharp";
import type { Socket } from "socket.io";
import { rateLimiter } from "./auth.js";
import { MAX_PIXELS, readImage } from "./images.js";
import { addressOf, limitPer } from "./limits.js";
import { publicUrl, putWebp, r2Ready, removeFiles } from "./r2.js";

/**
 * Profile photos, kept in Cloudflare R2. The bucket is public, so a photo's address is all anyone needs to see it;
 * the address is only given to the people its owner chats with.
 */

const FOLDER = "profile";
const SIDE = 512;
const NAME_RE = /^([0-9a-f]{32})-([0-9a-f]{32})\.webp$/;

/**
 * Ties a photo to its owner without a database, and without showing who that is: the owner's id is a secret, and
 * two photos of the same person have nothing in common.
 */
const ownerMark = (clientId: string, random: string) =>
  createHash("sha256").update(`${clientId}:${random}`).digest("hex").slice(0, 32);

const newName = (clientId: string) => {
  const random = randomBytes(16).toString("hex");
  return `${random}-${ownerMark(clientId, random)}.webp`;
};

/** The file name in a photo address a client sent, if it's one this person uploaded. */
function ownName(url: unknown, clientId: string): string | null {
  if (typeof url !== "string" || url.length > 500) return null;
  const name = url.slice(url.lastIndexOf("/") + 1);
  const m = NAME_RE.exec(name);
  return m && m[2] === ownerMark(clientId, m[1]) ? name : null;
}

/** The address to show strangers: rebuilt here, so nobody can point them at some other site or someone else's photo. */
export function ownPhotoUrl(url: unknown, clientId: string): string | null {
  const name = r2Ready && ownName(url, clientId);
  return name ? publicUrl(`${FOLDER}/${name}`) : null;
}

/**
 * Every photo is stored as a square WebP, whatever the browser sent (Safari can only make JPEGs). Making a new file
 * also drops hidden details like the place it was taken, and refuses files that only look like a photo.
 */
export const toWebp = (data: Buffer) =>
  sharp(data, { limitInputPixels: MAX_PIXELS })
    .rotate() // as the camera was held
    .resize(SIDE, SIDE, { fit: "cover", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();

/** Everyone together, so made-up browser ids can't fill the bucket. */
const allowAnyone = rateLimiter(300, 10 * 60_000);
const allowPerson = limitPer(6, 10 * 60_000);
const allowAddress = limitPer(60, 10 * 60_000);

export function trackPhotos(socket: Socket) {
  const clientId = socket.data.clientId as string;

  socket.on("set_photo", async (raw: unknown, ack: unknown) => {
    if (typeof ack !== "function") return;
    if (!r2Ready) return ack({ error: "not_set_up" });
    const image = readImage(raw);
    if (typeof image === "string") return ack({ error: image });
    if (!allowPerson(clientId) || !allowAddress(addressOf(socket.request)) || !allowAnyone()) return ack({ error: "rate_limited" });
    const key = `${FOLDER}/${newName(clientId)}`;
    const webp = await toWebp(image.data).catch(() => null);
    if (!webp) return ack({ error: "bad_image" });
    try {
      await putWebp(key, webp, "public, max-age=86400");
      ack({ url: publicUrl(key) });
    } catch (err) {
      console.error("photo upload failed", err);
      ack({ error: "failed" });
    }
  });

  socket.on("remove_photo", (url: unknown) => {
    const name = r2Ready && ownName(url, clientId);
    if (name) void removeFiles([`${FOLDER}/${name}`]);
  });
}
