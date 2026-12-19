"use client";

import { createContext, useContext, useEffect, useState } from "react";

/** The server refuses anything bigger (server/src/images.ts). A little under, to be safe. */
const MAX_BYTES = 195 * 1024;
const SIDES = [1600, 1280, 1024, 800, 640];
const QUALITIES = [0.82, 0.72, 0.62, 0.5];

export interface Shrunk {
  blob: Blob;
  w: number;
  h: number;
}

let webp: boolean | null = null;
/** Safari can't make WebP: it quietly hands back a PNG. JPEG there. */
function canWebp() {
  if (webp === null) {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    webp = c.toDataURL("image/webp").startsWith("data:image/webp");
  }
  return webp;
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * Shrinks a photo to under 200 KB while keeping it sharp: about 1600 px on the long side first, then
 * lower quality, then smaller, until it fits. The phone's rotation (EXIF) is applied by the browser.
 */
export async function shrinkImage(file: File): Promise<Shrunk> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const { naturalWidth: w0, naturalHeight: h0 } = img;
    if (!w0 || !h0) throw new Error("empty image");
    const type = canWebp() ? "image/webp" : "image/jpeg";
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;

    for (const side of SIDES) {
      const scale = Math.min(1, side / Math.max(w0, h0));
      const w = Math.max(1, Math.round(w0 * scale));
      const h = Math.max(1, Math.round(h0 * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = "#fff"; // transparent parts of a PNG would turn black in a JPEG
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, w, h);
      for (const q of QUALITIES) {
        const blob = await toBlob(canvas, type, q);
        if (blob && blob.size <= MAX_BYTES) return { blob, w, h };
      }
    }
    throw new Error("too big");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A profile photo: the middle square, small. The server turns it into WebP, so it goes there in good quality. */
export async function squarePhoto(file: File, side = 512): Promise<Shrunk> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const from = Math.min(img.naturalWidth, img.naturalHeight);
    if (!from) throw new Error("empty image");
    const canvas = document.createElement("canvas");
    const size = (canvas.width = canvas.height = Math.min(side, from));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff"; // transparent parts of a PNG would turn black in a JPEG
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (img.naturalWidth - from) / 2, (img.naturalHeight - from) / 2, from, from, 0, 0, size, size);
    for (const q of [0.92, ...QUALITIES]) {
      const blob = await toBlob(canvas, canWebp() ? "image/webp" : "image/jpeg", q);
      if (blob && blob.size <= MAX_BYTES) return { blob, w: size, h: size };
    }
    throw new Error("too big");
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- showing photos ----------

/** message id -> picture to show (object URL), or null once it's gone from the server. */
const cache = new Map<string, Promise<string | null>>();

/** A photo I just sent: shown right away from the local copy, without downloading it back. */
export function rememberImage(id: string, blob: Blob) {
  cache.set(id, Promise.resolve(URL.createObjectURL(blob)));
}

/** The server gave my photo its real id: keep using the local copy. */
export function renameImage(from: string, to: string) {
  const hit = cache.get(from);
  if (hit && !cache.has(to)) cache.set(to, hit);
}

/** How this chat gets a photo's bytes: stranger chats ask over the socket, friend chats over HTTP. */
export type ImageLoader = (messageId: string) => Promise<Blob | null>;
export const ImageLoaderContext = createContext<ImageLoader>(async () => null);

/** The photo for a message: a URL, null while loading, or "gone". */
export function useChatImage(messageId: string): string | null | "gone" {
  const load = useContext(ImageLoaderContext);
  const [url, setUrl] = useState<string | null | "gone">(null);
  useEffect(() => {
    let alive = true;
    let hit = cache.get(messageId);
    if (!hit) {
      hit = load(messageId)
        .then((b) => (b ? URL.createObjectURL(b) : null))
        .catch(() => null);
      cache.set(messageId, hit);
      // A failed download may work later (e.g. back online), so don't remember failures.
      void hit.then((u) => u === null && cache.delete(messageId));
    }
    void hit.then((u) => alive && setUrl(u ?? "gone"));
    return () => {
      alive = false;
    };
  }, [messageId, load]);
  return url;
}
