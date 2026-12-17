import mongoose, { Schema } from "mongoose";

/** One chat between two strangers. Created with its first message; the messages are in `messages`. */
const conversationSchema = new Schema(
  {
    _id: String, // the live room's id
    participants: { type: [String], required: true }, // anonymous browser ids
    status: { type: String, enum: ["active", "ended"], required: true },
    startedAt: { type: Date, required: true },
    endedAt: { type: Date, default: null },
    endedBy: { type: String, default: null }, // who left or dropped
    endReason: { type: String, enum: ["left", "disconnected", "server_stopped", null], default: null },
    messageCount: { type: Number, required: true },
    lastMessageAt: { type: Date, required: true },
  },
  { versionKey: false },
);
conversationSchema.index({ participants: 1, lastMessageAt: -1 });
conversationSchema.index({ lastMessageAt: -1 });
conversationSchema.index({ status: 1 }, { partialFilterExpression: { status: "active" } });

export const Conversation = mongoose.model("Conversation", conversationSchema);
