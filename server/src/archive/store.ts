import mongoose from "mongoose";
import { Conversation } from "../models/Conversation.js";
import { Message } from "../models/Message.js";
import type { ArchivedMessage, ConversationState, Entry, Reaction } from "./types.js";

/** Writes a batch to MongoDB in two requests. Safe to repeat: everything is keyed by id. */
export async function writeEntries(entries: Entry[]) {
  if (mongoose.connection.readyState !== 1) throw new Error("database not connected");

  // One write per message and per conversation, whatever happened to it in this batch.
  const messages = new Map<string, { message?: ArchivedMessage; reactions?: Reaction[] }>();
  const conversations = new Map<string, ConversationState>();
  for (const e of entries) {
    if (e.type === "message") messages.set(e.message.id, { message: e.message, reactions: [] });
    if (e.type === "reactions") messages.set(e.messageId, { ...messages.get(e.messageId), reactions: e.reactions });
    if (e.type !== "reactions") conversations.set(e.conversation.id, e.conversation);
  }

  // `as never`: ids are strings here, which the driver's default types don't expect.
  const options = { ordered: false, writeConcern: { w: "majority" as const } };
  if (messages.size) {
    const ops = [...messages].map(([_id, { message: m, reactions }]) => ({
      updateOne: {
        filter: { _id },
        update: {
          ...(m && {
            $setOnInsert: {
              conversationId: m.conversationId,
              seq: m.seq,
              sender: m.sender,
              text: m.text,
              at: new Date(m.at),
              replyTo: m.replyTo,
            },
          }),
          $set: { reactions },
        },
        upsert: !!m,
      },
    }));
    await Message.collection.bulkWrite(ops as never, options);
  }
  if (conversations.size) {
    const ops = [...conversations].map(([_id, c]) => ({
      updateOne: {
        filter: { _id },
        update: {
          $setOnInsert: { participants: c.participants, startedAt: new Date(c.startedAt) },
          $set: {
            status: c.ended ? "ended" : "active",
            endedAt: c.ended && new Date(c.ended.at),
            endedBy: c.ended && c.ended.by,
            endReason: c.ended && c.ended.reason,
            messageCount: c.messageCount,
            lastMessageAt: new Date(c.lastMessageAt),
          },
        },
        upsert: true,
      },
    }));
    await Conversation.collection.bulkWrite(ops as never, options);
  }
}

/**
 * Chats that were open when the server stopped never got an ending. Give them one; if their people come back
 * and carry on, the next message makes them active again.
 */
export function closeInterrupted(before: Date) {
  return Conversation.updateMany(
    { status: "active", lastMessageAt: { $lt: before } },
    [{ $set: { status: "ended", endedAt: "$lastMessageAt", endReason: "server_stopped" } }],
    { updatePipeline: true },
  );
}
