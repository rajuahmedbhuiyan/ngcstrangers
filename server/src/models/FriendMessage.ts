import mongoose, { Schema } from "mongoose";

const friendMessageSchema = new Schema({
  friendshipId: { type: Schema.Types.ObjectId, required: true },
  sender: { type: String, required: true },
  text: { type: String, required: true },
  at: { type: Date, required: true, default: () => new Date() },
  /** Only on messages carried over from the stranger chat they met in: its id there. */
  sourceId: { type: String },
  // The quoted message: `messageId` for replies written here, `sourceId` for carried-over ones. Or the story it answers.
  replyTo: {
    type: new Schema(
      { messageId: Schema.Types.ObjectId, sourceId: String, storyId: String, sender: String, text: String },
      { _id: false },
    ),
    default: undefined,
  },
  reactions: { type: [new Schema({ by: String, emoji: String }, { _id: false })], default: undefined },
  /**
   * A photo. `text` then holds PHOTO_TEXT. `key` is its file in R2; older photos, and ones sent while R2 can't be
   * used, are here in `data` instead.
   */
  image: {
    type: new Schema({ key: String, data: Buffer, type: String, w: Number, h: Number }, { _id: false }),
    default: undefined,
  },
  /** Taken back by its sender: nothing that was in it is kept, and `text` is a placeholder. */
  unsent: { type: Boolean },
  /** Someone reacted in the friend chat, so the stranger chat no longer decides the reactions. */
  reactedHere: { type: Boolean },
});
friendMessageSchema.index({ friendshipId: 1, at: -1 });
friendMessageSchema.index(
  { friendshipId: 1, sourceId: 1 },
  { unique: true, partialFilterExpression: { sourceId: { $type: "string" } } },
);

export const FriendMessage = mongoose.model("FriendMessage", friendMessageSchema);
