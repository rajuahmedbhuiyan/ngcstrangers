import express from "express";
import mongoose from "mongoose";
import type { Server, Socket } from "socket.io";
import { isAbusive } from "./moderation/filter.js";
import { ownerFrom, rateLimiter } from "./auth.js";
import { FriendMessage } from "./models/FriendMessage.js";
import { Friendship } from "./models/Friendship.js";

const MAX_DM_LENGTH = 1000;
const HISTORY_LIMIT = 1000;
const OFFLINE_DELAY_MS = 4000; // a reload shouldn't flash "offline"

/** A message from a stranger chat, with people identified by client id. */
export interface SharedMessage {
  sourceId: string;
  sender: string;
  text: string;
  at: Date;
  replyTo?: { sourceId: string; sender: string; text: string };
  reactions: { by: string; emoji: string }[];
}

const userRoom = (clientId: string) => `client:${clientId}`;
const otherOf = (members: string[], me: string) => members.find((m) => m !== me) ?? me;

export function createFriends(io: Server) {
  const isOnline = (clientId: string) => (io.sockets.adapter.rooms.get(userRoom(clientId))?.size ?? 0) > 0;

  async function membership(friendId: unknown, me: string) {
    if (typeof friendId !== "string" || !mongoose.isValidObjectId(friendId)) return null;
    return Friendship.findOne({ _id: friendId, members: me });
  }

  /**
   * Called when both people said yes. Their chat so far becomes the start of the friend chat.
   * Returns the friendship id (existing or new).
   */
  async function makeFriends(a: string, b: string, history: SharedMessage[]): Promise<string> {
    const members = [a, b].sort();
    const doc = await Friendship.findOneAndUpdate(
      { key: members.join("|") },
      { $setOnInsert: { members, key: members.join("|") } },
      { upsert: true, returnDocument: "after" },
    );
    const id = String(doc._id);
    await keepMessages(id, history);
    const now = new Date(); // both are here reading it, so nothing starts as unread
    await Friendship.updateOne({ _id: id }, { $set: { [`reads.${a}`]: now, [`reads.${b}`]: now } });
    for (const m of members) io.to(userRoom(m)).emit("friends_changed");
    return id;
  }

  /** Copy stranger-chat messages into the friend chat. Safe to repeat: each one is stored once, then updated. */
  async function keepMessages(friendId: string, messages: SharedMessage[]) {
    const last = messages.at(-1);
    if (!last || !(await Friendship.exists({ _id: friendId }))) return; // nothing to do, or unfriended meanwhile
    await FriendMessage.bulkWrite(
      messages.map(({ sourceId, reactions, ...rest }) => ({
        updateOne: {
          filter: { friendshipId: new mongoose.Types.ObjectId(friendId), sourceId },
          update: { $set: { reactions }, $setOnInsert: rest },
          upsert: true,
        },
      })),
    );
    await Friendship.updateOne(
      { _id: friendId, $or: [{ "lastMessage.at": { $lt: last.at } }, { lastMessage: { $exists: false } }] },
      { $set: { lastMessage: { sender: last.sender, text: last.text.slice(0, 200), at: last.at } } },
    );
  }

  /** Someone read the stranger chat up to now: don't show those messages as unread in Friends. */
  async function markRead(friendId: string, clientId: string) {
    await Friendship.updateOne({ _id: friendId }, { $max: { [`reads.${clientId}`]: new Date() } });
  }

  async function notifyPresence(clientId: string, online: boolean) {
    const friendships = await Friendship.find({ members: clientId }, { members: 1 }).lean();
    for (const f of friendships) {
      io.to(userRoom(otherOf(f.members, clientId))).emit("friend_presence", { friendId: String(f._id), online });
    }
  }

  // ---------- REST ----------
  const router = express.Router();

  router.get("/", async (req, res) => {
    const me = ownerFrom(req);
    if (!me) return void res.status(400).json({ error: "Missing client id" });
    const docs = await Friendship.find({ members: me }).sort({ updatedAt: -1 }).lean();
    const list = await Promise.all(
      docs.map(async (f) => {
        const other = otherOf(f.members, me);
        const reads = (f.reads ?? {}) as Record<string, Date>;
        const unread = await FriendMessage.countDocuments({
          friendshipId: f._id,
          sender: other,
          at: { $gt: reads[me] ?? new Date(0) },
        });
        return {
          id: String(f._id),
          since: f.createdAt,
          online: isOnline(other),
          unread,
          lastMessage: f.lastMessage
            ? { from: f.lastMessage.sender === me ? "me" : "friend", text: f.lastMessage.text, at: f.lastMessage.at }
            : null,
        };
      }),
    );
    res.json(list);
  });

  router.get("/:id", async (req, res) => {
    const me = ownerFrom(req);
    if (!me) return void res.status(400).json({ error: "Missing client id" });
    const f = await membership(req.params.id, me);
    if (!f) return void res.status(404).json({ error: "Friend not found" });
    const other = otherOf(f.members, me);
    const messages = await FriendMessage.find({ friendshipId: f._id }).sort({ at: -1, _id: -1 }).limit(HISTORY_LIMIT).lean();
    const bySource = new Map(messages.filter((m) => m.sourceId).map((m) => [m.sourceId, String(m._id)]));
    const who = (clientId?: string | null) => (clientId === me ? "me" : "friend");
    res.json({
      id: String(f._id),
      since: f.createdAt,
      online: isOnline(other),
      theirLastRead: f.reads?.get(other) ?? null,
      messages: messages.reverse().map((m) => ({
        id: String(m._id),
        from: who(m.sender),
        text: m.text,
        at: m.at,
        replyTo: m.replyTo
          ? { id: bySource.get(m.replyTo.sourceId), from: who(m.replyTo.sender), text: m.replyTo.text }
          : undefined,
        reactions: m.reactions?.length
          ? Object.fromEntries(m.reactions.map((r) => [who(r.by), r.emoji]))
          : undefined,
      })),
    });
  });

  router.delete("/:id", async (req, res) => {
    const me = ownerFrom(req);
    if (!me) return void res.status(400).json({ error: "Missing client id" });
    const f = await membership(req.params.id, me);
    if (!f) return void res.status(404).json({ error: "Friend not found" });
    await Promise.all([Friendship.deleteOne({ _id: f._id }), FriendMessage.deleteMany({ friendshipId: f._id })]);
    for (const m of f.members) {
      io.to(userRoom(m)).emit("friend_removed", { friendId: String(f._id) });
      io.to(userRoom(m)).emit("friends_changed");
    }
    res.status(204).end();
  });

  // ---------- sockets ----------
  const offlineTimers = new Map<string, NodeJS.Timeout>();

  function attach(socket: Socket) {
    const me = socket.data.clientId as string;
    const wasOnline = isOnline(me);
    socket.join(userRoom(me));
    clearTimeout(offlineTimers.get(me));
    offlineTimers.delete(me);
    if (!wasOnline) notifyPresence(me, true).catch(() => {});

    socket.on("disconnect", () => {
      if (isOnline(me)) return;
      clearTimeout(offlineTimers.get(me));
      offlineTimers.set(
        me,
        setTimeout(() => {
          offlineTimers.delete(me);
          if (!isOnline(me)) notifyPresence(me, false).catch(() => {});
        }, OFFLINE_DELAY_MS),
      );
    });

    const allowSend = rateLimiter(8, 3000);

    socket.on("dm_send", async (payload: unknown) => {
      const { friendId, text: rawText, tempId: rawTempId } = (payload ?? {}) as Record<string, unknown>;
      const tempId = typeof rawTempId === "string" ? rawTempId.slice(0, 64) : "";
      const fail = (reason: string) => socket.emit("dm_failed", { friendId, tempId, reason });
      if (typeof rawText !== "string") return;
      const text = rawText.trim().slice(0, MAX_DM_LENGTH);
      if (!text) return fail("empty");
      if (!allowSend()) return fail("rate_limited");
      if (isAbusive(text)) return fail("abusive");
      const f = await membership(friendId, me);
      if (!f) return fail("not_friends");

      const msg = await FriendMessage.create({ friendshipId: f._id, sender: me, text });
      f.lastMessage = { sender: me, text: text.slice(0, 200), at: msg.at };
      f.reads.set(me, msg.at); // writing means you've read everything before it
      await f.save();

      const base = { id: String(msg._id), text, at: msg.at };
      const other = otherOf(f.members, me);
      io.to(userRoom(me)).emit("dm", { friendId: String(f._id), msg: { ...base, from: "me", tempId } });
      if (other !== me) io.to(userRoom(other)).emit("dm", { friendId: String(f._id), msg: { ...base, from: "friend" } });
    });

    socket.on("dm_typing", async (payload: unknown) => {
      const { friendId, typing } = (payload ?? {}) as Record<string, unknown>;
      const f = await membership(friendId, me);
      if (f) io.to(userRoom(otherOf(f.members, me))).emit("dm_typing", { friendId: String(f._id), typing: typing === true });
    });

    socket.on("dm_read", async (friendId: unknown) => {
      const f = await membership(friendId, me);
      if (!f) return;
      const at = new Date();
      f.reads.set(me, at);
      await f.save();
      io.to(userRoom(otherOf(f.members, me))).emit("dm_read", { friendId: String(f._id), at });
      io.to(userRoom(me)).emit("friends_changed"); // refresh unread badges in other tabs
    });
  }

  return { router, attach, makeFriends, keepMessages, markRead };
}
