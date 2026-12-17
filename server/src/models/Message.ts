import mongoose, { Schema } from "mongoose";

/** Every message sent between strangers. Friend chats are in `friendmessages`. */
const messageSchema = new Schema(
  {
    _id: String,
    conversationId: { type: String, required: true },
    seq: { type: Number, required: true }, // 1, 2, 3… within the conversation
    sender: { type: String, required: true }, // one of the conversation's participants
    text: { type: String, required: true },
    at: { type: Date, required: true },
    replyTo: {
      type: new Schema({ messageId: String, sender: String, text: String }, { _id: false }),
      default: null,
    },
    reactions: { type: [new Schema({ by: String, emoji: String }, { _id: false })], default: [] },
  },
  { versionKey: false },
);
messageSchema.index({ conversationId: 1, seq: 1 });
messageSchema.index({ sender: 1, at: -1 });

export const Message = mongoose.model("Message", messageSchema);
