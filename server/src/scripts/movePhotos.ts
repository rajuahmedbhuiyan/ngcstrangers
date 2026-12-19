import "dotenv/config";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { asWebp, type Image } from "../images.js";
import { getFile, putWebp, r2Ready, removeFiles } from "../r2.js";

/**
 * Moves friends' photos that are in MongoDB to R2, in two steps that can each be run again safely:
 *
 *   npx tsx src/scripts/movePhotos.ts copy    puts a WebP of each in R2 and notes its name; MongoDB keeps the photo
 *   npx tsx src/scripts/movePhotos.ts clear   checks each one in R2, then takes the photo out of MongoDB
 *
 * Only run `clear` once every running server reads photos from R2: an older one would show them as gone.
 */

const step = process.argv[2];
if (step !== "copy" && step !== "clear") throw new Error("Say which step: copy or clear");
if (!r2Ready) throw new Error("R2 isn't set up: see .env.example");
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error("MONGODB_URI isn't set");

await mongoose.connect(uri, /^[^/]+\/\/[^/]+\/[^?]/.test(uri) ? {} : { dbName: "ngcstrangers" });
type Row = { _id: mongoose.Types.ObjectId; image: Image & { key?: string } };
const messages = mongoose.connection.db!.collection<Row>("friendmessages");
const rows = await messages
  .find(
    { "image.data": { $exists: true }, "image.key": { $exists: step === "clear" } },
    { projection: { image: 1 }, promoteBuffers: true },
  )
  .toArray();
console.log(`${step}: ${rows.length} photos`);

let done = 0;
for (const { _id, image } of rows) {
  try {
    const webp = await asWebp(image);
    if (webp.w !== image.w || webp.h !== image.h) throw new Error("its size isn't what the message says");
    const key = image.key ?? `friends/${randomBytes(24).toString("hex")}.webp`;
    if (step === "copy") await putWebp(key, webp.data, "private, no-store");
    if (!(await getFile(key))?.equals(webp.data)) throw new Error("the copy in R2 isn't the same photo");
    const { modifiedCount } =
      step === "copy"
        ? await messages.updateOne({ _id, "image.key": { $exists: false } }, { $set: { "image.key": key } })
        : await messages.updateOne(
            { _id, "image.key": key },
            { $set: { "image.type": "image/webp" }, $unset: { "image.data": "" } },
          );
    if (modifiedCount) done++;
    else if (step === "copy") await removeFiles([key]); // the message is gone, or was copied meanwhile
  } catch (err) {
    console.error(`left as it was: ${_id}`, err);
    process.exitCode = 1;
  }
}
console.log(`${step}: ${done} of ${rows.length} done`);
await mongoose.disconnect();
