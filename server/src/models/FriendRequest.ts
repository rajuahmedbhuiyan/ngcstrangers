import mongoose, { Schema } from "mongoose";

const DAYS_KEPT = 30;

/** "Add friend" on a stranger's story or by their friend ID, waiting for their answer. People are anonymous browser ids. */
const friendRequestSchema = new Schema({
  from: { type: String, required: true },
  to: { type: String, required: true, index: true },
  /** What the one asking showed strangers at that moment. */
  name: String,
  gender: String,
  photo: String,
  via: { type: String, enum: ["story", "code"] },
  /** They said no. Kept, so they aren't asked again; the one asking isn't told. */
  declined: Boolean,
  at: { type: Date, default: Date.now, expires: DAYS_KEPT * 24 * 60 * 60 },
});
friendRequestSchema.index({ from: 1, to: 1 }, { unique: true });

export const FriendRequest = mongoose.model("FriendRequest", friendRequestSchema);
