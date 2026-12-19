import mongoose, { Schema, type InferSchemaType } from "mongoose";

const messageSchema = new Schema(
  {
    from: { type: String, enum: ["me", "stranger"], required: true },
    text: { type: String, required: true },
    at: { type: Date, required: true },
    replyTo: {
      type: new Schema(
        { from: { type: String, enum: ["me", "stranger"] }, text: String },
        { _id: false },
      ),
      default: undefined,
    },
    reactions: {
      type: new Schema({ me: String, stranger: String }, { _id: false }),
      default: undefined,
    },
    /** Taken back before the chat was saved. */
    unsent: Boolean,
  },
  { _id: false },
);

const chatSchema = new Schema(
  {
    // Anonymous browser id of the person who saved this chat.
    ownerId: { type: String, required: true, index: true },
    // The live room this transcript came from; saving the same room again updates it.
    roomId: { type: String, required: true },
    messages: { type: [messageSchema], default: [] },
  },
  { timestamps: true },
);

chatSchema.index({ ownerId: 1, roomId: 1 }, { unique: true });

/** `roomId` of a saved friend chat: its friendship, so saving it again updates it too. It stays after they unfriend. */
const FRIEND_ROOM = "friend:";
export const friendRoom = (friendId: string) => `${FRIEND_ROOM}${friendId}`;
/** Which friend a saved chat was with, or null for a stranger. */
export const friendIdFrom = (roomId: string) =>
  roomId.startsWith(FRIEND_ROOM) ? roomId.slice(FRIEND_ROOM.length) : null;

export type ChatDoc = InferSchemaType<typeof chatSchema>;
export const Chat = mongoose.model("Chat", chatSchema);
