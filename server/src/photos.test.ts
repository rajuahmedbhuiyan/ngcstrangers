import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { asWebp } from "./images.js";
import { toWebp } from "./photos.js";

const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#e0559b" } }).withExif({ IFD0: { Make: "Phone" } });

test("any photo becomes a square WebP without the camera's details", async () => {
  for (const input of [picture(1200, 800).jpeg(), picture(1200, 800).webp()]) {
    const out = await sharp(await toWebp(await input.toBuffer())).metadata();
    assert.deepEqual([out.format, out.width, out.height, out.exif], ["webp", 512, 512, undefined]);
  }
});

test("a file that only starts like a photo is refused", async () => {
  await assert.rejects(toWebp(Buffer.from([0xff, 0xd8, 0xff, 0, 1, 2, 3])));
});

test("a chat photo becomes WebP and keeps its shape", async () => {
  const jpeg = await picture(1200, 800).jpeg().toBuffer();
  const out = await asWebp({ data: jpeg, type: "image/jpeg", w: 1, h: 1 });
  const { format, exif } = await sharp(out.data).metadata();
  assert.deepEqual([out.type, out.w, out.h, format, exif], ["image/webp", 1200, 800, "webp", undefined]);
  const webp = await picture(300, 400).webp().toBuffer();
  assert.deepEqual(await asWebp({ data: webp, type: "image/webp", w: 1, h: 1 }), {
    data: webp,
    type: "image/webp",
    w: 300,
    h: 400,
  });
});
