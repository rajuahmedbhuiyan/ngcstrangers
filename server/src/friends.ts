import { randomBytes } from "node:crypto";
import express from "express";
import mongoose from "mongoose";
import type { Server, Socket } from "socket.io";
import { PHOTO_TEXT, asWebp, readImage, type Image } from "./images.js";
import { isAbusive } from "./moderation/filter.js";
import { abusiveBlock } from "./moderation/optOut.js";
import { ownerFrom, rateLimiter } from "./auth.js";
import { FriendMessage } from "./models/FriendMessage.js";
import { Friendship } from "./models/Friendship.js";
import { QUOTE_MAX, REACTIONS } from "./matchmaker.js";
import { getFile, putWebp, r2Ready, removeFiles } from "./r2.js";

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

/** A photo in a message: its file in R2, or the picture itself when it has to go in the database. */
type StoredImage = Omit<Image, "data"> & ({ key: string } | { data: Buffer });

/**
 * Puts a photo in R2. Its name there is random and never leaves the server: the bucket is public, and this photo is
 * only for two people (they get it from the route below). If R2 can't be used, the photo still goes through.
 */
async function storeImage(image: Image): Promise<StoredImage> {
  const { data, ...rest } = image;
  if (!r2Ready) return image;
  const key = `friends/${randomBytes(24).toString("hex")}.webp`;
  try {
    await putWebp(key, data, "private, no-store");
    return { ...rest, key };
  } catch (err) {
    console.error("photo upload failed, keeping it in the database", err);
    return image;
  }
}

const userRoom = (clientId: string) => `client:${clientId}`;
const reactionsFor = (reactions: { by?: string | null; emoji?: string | null }[] | null | undefined, me: string) =>
  Object.fromEntries((reactions ?? []).map((r) => [r.by === me ? "me" : "friend", r.emoji]));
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
      messages.flatMap(({ sourceId, reactions, ...rest }) => {
        const filter = { friendshipId: new mongoose.Types.ObjectId(friendId), sourceId };
        return [
          { updateOne: { filter, update: { $setOnInsert: { ...rest, reactions } }, upsert: true } },
          { updateOne: { filter: { ...filter, reactedHere: { $ne: true } }, update: { $set: { reactions } } } },
        ];
      }),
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
    const messages = await FriendMessage.find({ friendshipId: f._id }, { "image.data": 0 })
      .sort({ at: -1, _id: -1 })
      .limit(HISTORY_LIMIT)
      .lean();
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
          ? {
              id: m.replyTo.messageId ? String(m.replyTo.messageId) : bySource.get(m.replyTo.sourceId),
              from: who(m.replyTo.sender),
              text: m.replyTo.text,
            }
          : undefined,
        reactions: m.reactions?.length ? reactionsFor(m.reactions, me) : undefined,
        image: m.image ? { w: m.image.w, h: m.image.h } : undefined,
      })),
    });
  });

  /** A photo from a friend chat, for its two members only. */
  router.get("/:id/messages/:messageId/image", async (req, res) => {
    const me = ownerFrom(req);
    if (!me) return void res.status(400).json({ error: "Missing client id" });
    const f = await membership(req.params.id, me);
    if (!f || !mongoose.isValidObjectId(req.params.messageId)) return void res.status(404).end();
    // Not lean(): that gives MongoDB's own Binary instead of a Buffer, and the photo would go out empty.
    const m = await FriendMessage.findOne({ _id: req.params.messageId, friendshipId: f._id }, { image: 1 });
    if (!m?.image) return void res.status(404).end();
    let data: Buffer | null | undefined = m.image.data;
    if (m.image.key) {
      try {
        data = await getFile(m.image.key);
      } catch (err) {
        console.error("photo download failed", err);
        return void res.status(502).end();
      }
    }
    if (!data) return void res.status(404).end();
    res.set("Content-Type", m.image.key ? "image/webp" : (m.image.type ?? "image/jpeg"));
    res.set("Cache-Control", "private, max-age=31536000, immutable"); // a message's photo never changes
    res.send(data);
  });

  router.delete("/:id", async (req, res) => {
    const me = ownerFrom(req);
    if (!me) return void res.status(400).json({ error: "Missing client id" });
    const f = await membership(req.params.id, me);
    if (!f) return void res.status(404).json({ error: "Friend not found" });
    const photos = await FriendMessage.find(
      { friendshipId: f._id, "image.key": { $exists: true } },
      { "image.key": 1 },
    ).lean();
    await Promise.all([Friendship.deleteOne({ _id: f._id }), FriendMessage.deleteMany({ friendshipId: f._id })]);
    void removeFiles(photos.map((m) => m.image!.key!));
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

    type Friendship = NonNullable<Awaited<ReturnType<typeof membership>>>;

    /** Stores a message (text, or a photo with PHOTO_TEXT) and shows it to both people. */
    async function deliver(f: Friendship, text: string, tempId: string, replyToId: unknown, image?: StoredImage) {
      const target =
        typeof replyToId === "string" && mongoose.isValidObjectId(replyToId)
          ? await FriendMessage.findOne({ _id: replyToId, friendshipId: f._id }, { "image.data": 0 }).lean()
          : null;
      const replyTo = target
        ? { messageId: target._id, sender: target.sender, text: target.text.slice(0, QUOTE_MAX) }
        : undefined;

      const msg = await FriendMessage.create({ friendshipId: f._id, sender: me, text, replyTo, image });
      f.lastMessage = { sender: me, text: text.slice(0, 200), at: msg.at };
      f.reads.set(me, msg.at); // writing means you've read everything before it
      await f.save();

      const viewFor = (viewer: string) => ({
        id: String(msg._id),
        from: viewer === me ? "me" : "friend",
        text,
        at: msg.at,
        replyTo: replyTo && {
          id: String(replyTo.messageId),
          from: replyTo.sender === viewer ? "me" : "friend",
          text: replyTo.text,
        },
        image: image ? { w: image.w, h: image.h } : undefined,
      });
      const other = otherOf(f.members, me);
      io.to(userRoom(me)).emit("dm", { friendId: String(f._id), msg: { ...viewFor(me), tempId } });
      if (other !== me) io.to(userRoom(other)).emit("dm", { friendId: String(f._id), msg: viewFor(other) });
    }

    socket.on("dm_send", async (payload: unknown) => {
      const { friendId, text: rawText, tempId: rawTempId, replyTo: replyToId } = (payload ?? {}) as Record<string, unknown>;
      const tempId = typeof rawTempId === "string" ? rawTempId.slice(0, 64) : "";
      const fail = (reason: string) => socket.emit("dm_failed", { friendId, tempId, reason });
      if (typeof rawText !== "string") return;
      const text = rawText.trim().slice(0, MAX_DM_LENGTH);
      if (!text) return fail("empty");
      if (!allowSend()) return fail("rate_limited");
      const f = await membership(friendId, me);
      if (!f) return fail("not_friends");
      if (isAbusive(text)) {
        const blocked = abusiveBlock(io, me, otherOf(f.members, me));
        if (blocked) return fail(blocked);
      }
      await deliver(f, text, tempId, replyToId);
    });

    const allowImage = rateLimiter(4, 10_000);

    /** A photo for a friend: turned into WebP and stored in R2. */
    socket.on("dm_image", async (payload: unknown) => {
      const { friendId, tempId: rawTempId, replyTo: replyToId, ...raw } = (payload ?? {}) as Record<string, unknown>;
      const tempId = typeof rawTempId === "string" ? rawTempId.slice(0, 64) : "";
      const fail = (reason: string) => socket.emit("dm_failed", { friendId, tempId, reason });
      const image = readImage(raw);
      if (typeof image === "string") return fail(image);
      if (!allowImage()) return fail("rate_limited");
      try {
        if (!(await membership(friendId, me))) return fail("not_friends");
        const webp = await asWebp(image).catch(() => null);
        if (!webp) return fail("bad_image");
        const stored = await storeImage(webp);
        // Uploading takes a moment: they may not be friends anymore.
        const f = await membership(friendId, me);
        if (!f) {
          if ("key" in stored) void removeFiles([stored.key]);
          return fail("not_friends");
        }
        await deliver(f, PHOTO_TEXT, tempId, replyToId, stored);
      } catch (err) {
        console.error("photo save failed", err);
        fail("server");
      }
    });

    const allowReact = rateLimiter(15, 3000);

    /** Set my reaction on a message, or remove it (emoji null). Answers true once it's saved. */
    socket.on("dm_react", async (payload: unknown, done: unknown) => {
      const answer = (ok: boolean) => typeof done === "function" && done(ok);
      const { friendId, messageId, emoji } = (payload ?? {}) as Record<string, unknown>;
      if (emoji !== null && !REACTIONS.includes(emoji as string)) return answer(false);
      if (typeof messageId !== "string" || !mongoose.isValidObjectId(messageId) || !allowReact()) return answer(false);
      try {
        const f = await membership(friendId, me);
        if (!f) return answer(false);
        // One atomic step, so both people reacting at the same moment can't undo each other.
        const others = { $filter: { input: { $ifNull: ["$reactions", []] }, cond: { $ne: ["$$this.by", me] } } };
        const msg = await FriendMessage.findOneAndUpdate(
          { _id: messageId, friendshipId: f._id },
          [
            {
              $set: {
                reactedHere: true,
                reactions: emoji === null ? others : { $concatArrays: [others, [{ by: me, emoji }]] },
              },
            },
          ],
          { returnDocument: "after", updatePipeline: true },
        ).lean();
        if (!msg) return answer(false);
        for (const m of new Set(f.members)) {
          io.to(userRoom(m)).emit("dm_reaction", {
            friendId: String(f._id),
            messageId,
            reactions: reactionsFor(msg.reactions, m),
          });
        }
        answer(true);
      } catch (err) {
        console.error("dm_react failed", err);
        answer(false);
      }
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
