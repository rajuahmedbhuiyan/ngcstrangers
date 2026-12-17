import mongoose, { Schema } from "mongoose";

const friendMessageSchema = new Schema({
  friendshipId: { type: Schema.Types.ObjectId, required: true },
  sender: { type: String, required: true },
  text: { type: String, required: true },
  at: { type: Date, required: true, default: () => new Date() },
  // Only on messages carried over from the stranger chat they met in: its id there, quote and reactions.
  sourceId: { type: String },
  replyTo: {
    type: new Schema({ sourceId: String, sender: String, text: String }, { _id: false }),
    default: undefined,
  },
  reactions: { type: [new Schema({ by: String, emoji: String }, { _id: false })], default: undefined },
});
friendMessageSchema.index({ friendshipId: 1, at: -1 });
friendMessageSchema.index(
  { friendshipId: 1, sourceId: 1 },
  { unique: true, partialFilterExpression: { sourceId: { $type: "string" } } },
);

export const FriendMessage = mongoose.model("FriendMessage", friendMessageSchema);
