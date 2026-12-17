import mongoose, { Schema } from "mongoose";

/** blockerId never gets matched with blockedId again (and vice versa). Ids are anonymous browser ids. */
const blockSchema = new Schema(
  {
    blockerId: { type: String, required: true },
    blockedId: { type: String, required: true },
  },
  { timestamps: true },
);
blockSchema.index({ blockerId: 1, blockedId: 1 }, { unique: true });

export const Block = mongoose.model("Block", blockSchema);
