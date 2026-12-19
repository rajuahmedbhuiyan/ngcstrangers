import { randomBytes, randomInt } from "node:crypto";
import express from "express";
import mongoose from "mongoose";
import type { Server, Socket } from "socket.io";
import { PHOTO_TEXT, asWebp, readImage, type Image } from "./images.js";
import { isAbusive } from "./moderation/filter.js";
import { abusiveBlock } from "./moderation/optOut.js";
import { ownerFrom, rateLimiter } from "./auth.js";
import { addressOf, limitPer } from "./limits.js";
import { Chat, friendRoom } from "./models/Chat.js";
import { FriendCode } from "./models/FriendCode.js";
import { FriendMessage } from "./models/FriendMessage.js";
import { FriendRequest } from "./models/FriendRequest.js";
import { Friendship } from "./models/Friendship.js";
import { REPORT_REASONS, Report } from "./models/Report.js";
import { Story } from "./models/Story.js";
import { QUOTE_MAX, REACTIONS, UNSENT_TEXT } from "./matchmaker.js";
import type { Profile } from "./profile.js";
import type { FriendNote } from "./push.js";
import { getFile, putWebp, r2Ready, removeFiles, signedUrl } from "./r2.js";

const MAX_DM_LENGTH = 1000;
const HISTORY_LIMIT = 1000;
/** Recent messages stored with a report. */
const REPORT_MESSAGES = 100;
/** What an answer to a story quotes. */
const STORY_TEXT = "📸 Story";
/** Friend requests one person can send in a day. */
const ASKS_A_DAY = 30;
/** Friend IDs: no letters or digits that look alike. */
const CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const CODE_LENGTH = 6;
const OFFLINE_DELAY_MS = 4000; // a reload shouldn't flash "offline"

/** A message from a stranger chat, with people identified by client id. */
export interface SharedMessage {
  sourceId: string;
  sender: string;
  text: string;
  at: Date;
  replyTo?: { sourceId: string; sender: string; text: string };
  reactions: { by: string; emoji: string }[];
  unsent?: boolean;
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

/** Every open tab of one person. */
export const userRoom = (clientId: string) => `client:${clientId}`;

/** What someone shows strangers right now, from any of their open tabs. */
export function profileOf(io: Server, clientId: string): Partial<Profile> {
  for (const id of io.sockets.adapter.rooms.get(userRoom(clientId)) ?? []) {
    const profile = io.sockets.sockets.get(id)?.data.profile as Profile | undefined;
    if (profile) return profile;
  }
  return {};
}

/** What a friend gets to see of it. */
const shownProfile = (p?: { name?: string | null; gender?: string | null; photo?: string | null } | null) => ({
  name: p?.name ?? null,
  gender: p?.gender ?? null,
  photo: p?.photo ?? null,
});

const reactionsFor = (reactions: { by?: string | null; emoji?: string | null }[] | null | undefined, me: string) =>
  Object.fromEntries((reactions ?? []).map((r) => [r.by === me ? "me" : "friend", r.emoji]));
const otherOf = (members: string[], me: string) => members.find((m) => m !== me) ?? me;

export function createFriends(
  io: Server,
  isBlocked: (a: string, b: string) => boolean,
  block: (blocker: string, blocked: string) => Promise<void>,
  notify: (to: string, note: FriendNote) => Promise<void>,
  /** Two people became friends outside a stranger chat, or (null) stopped being friends. */
  changed: (a: string, b: string, friendId: string | null) => void,
  /** A message carried over from a stranger chat was taken back: that chat may still be open. */
  unsentHere: (sourceId: string, sender: string) => void,
) {
  const isOnline = (clientId: string) => (io.sockets.adapter.rooms.get(userRoom(clientId))?.size ?? 0) > 0;

  async function membership(friendId: unknown, me: string) {
    if (typeof friendId !== "string" || !mongoose.isValidObjectId(friendId)) return null;
    return Friendship.findOne({ _id: friendId, members: me });
  }

  /**
   * Called when both people said yes. Their chat so far becomes the start of the friend chat.
   * Returns the friendship id (existing or new).
   */
  async function makeFriends(
    a: string,
    b: string,
    history: SharedMessage[],
    /** Profiles to start with, for someone who isn't here now. */
    profiles: Record<string, Partial<Profile>> = {},
  ): Promise<string> {
    const members = [a, b].sort();
    const doc = await Friendship.findOneAndUpdate(
      { key: members.join("|") },
      { $setOnInsert: { members, key: members.join("|") } },
      { upsert: true, returnDocument: "after" },
    );
    const id = String(doc._id);
    await keepMessages(id, history);
    const now = new Date(); // both are here reading it, so nothing starts as unread
    const start: Record<string, unknown> = { [`reads.${a}`]: now, [`reads.${b}`]: now };
    for (const m of members) {
      const profile = isOnline(m) ? profileOf(io, m) : profiles[m];
      if (profile) start[`profiles.${m}`] = shownProfile(profile);
    }
    await Friendship.updateOne({ _id: id }, { $set: start });
    for (const m of members) io.to(userRoom(m)).emit("friends_changed");
    return id;
  }

  /** The id of their friendship, or null when they aren't friends. */
  async function friendshipOf(a: string, b: string): Promise<string | null> {
    if (mongoose.connection.readyState !== 1) return null;
    const f = await Friendship.findOne({ key: [a, b].sort().join("|") }, { _id: 1 }).lean();
    return f && String(f._id);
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

  /**
   * Takes back one of the sender's own messages. It keeps its place in the chat, but nothing that was in it: the text,
   * the photo and what replies quote of it are deleted.
   */
  async function unsend(friendId: string, which: { _id: string } | { sourceId: string }, sender: string) {
    // Gives the message as it was.
    const msg = await FriendMessage.findOneAndUpdate(
      { ...which, friendshipId: friendId, sender, unsent: { $ne: true } },
      { $set: { unsent: true, text: UNSENT_TEXT, reactedHere: true }, $unset: { image: 1, replyTo: 1, reactions: 1 } },
      { returnDocument: "before", projection: { "image.data": 0 } },
    ).lean();
    if (!msg) return null;
    if (msg.image?.key) void removeFiles([msg.image.key]);
    const quotes: Record<string, unknown>[] = [{ "replyTo.messageId": msg._id }];
    if (msg.sourceId) quotes.push({ "replyTo.sourceId": msg.sourceId });
    const [f] = await Promise.all([
      Friendship.findById(friendId, { members: 1 }).lean(),
      FriendMessage.updateMany({ friendshipId: friendId, $or: quotes }, { $set: { "replyTo.text": UNSENT_TEXT } }),
      // Only if the friends list shows this one. Taking something back isn't news: the list keeps its order.
      Friendship.updateOne(
        { _id: friendId, "lastMessage.at": msg.at, "lastMessage.sender": sender },
        { $set: { "lastMessage.text": UNSENT_TEXT } },
        { timestamps: false },
      ),
    ]);
    for (const m of new Set(f?.members)) io.to(userRoom(m)).emit("dm_unsent", { friendId, messageId: String(msg._id) });
    return msg;
  }
  const unsendKept = async (friendId: string, sourceId: string, sender: string) =>
    void (await unsend(friendId, { sourceId }, sender));

  // ---------- friend IDs ----------

  async function codeOf(owner: string): Promise<string> {
    for (let i = 0; i < 5; i++) {
      const code = Array.from({ length: CODE_LENGTH }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join("");
      try {
        const doc = await FriendCode.findOneAndUpdate(
          { owner },
          { $setOnInsert: { owner, code } },
          { upsert: true, returnDocument: "after" },
        ).lean();
        return doc!.code;
      } catch (err) {
        if ((err as { code?: number }).code !== 11000) throw err; // taken, or made in another tab just now: once more
      }
    }
    throw new Error("no free friend ID found");
  }

  /** Friend IDs tried: too few to find someone by guessing. */
  const allowTry = limitPer(10, 60_000);
  const allowTryFrom = limitPer(100, 60_000);

  // ---------- friend requests ----------

  /** Both want it: they're friends now, and each gets the name the other shows, to start with. */
  async function accept(a: string, b: string, asked: Record<string, Partial<Profile>> = {}) {
    await FriendRequest.deleteMany({ $or: [{ from: a, to: b }, { from: b, to: a }] });
    const friendId = await makeFriends(a, b, [], asked);
    changed(a, b, friendId);
    for (const [to, about] of [[a, b], [b, a]]) {
      const name = profileOf(io, about).name ?? asked[about]?.name;
      if (name) io.to(userRoom(to)).emit("friend_named", { friendId, name });
    }
    return friendId;
  }

  /** Asks someone to be friends. If they had already asked, that's a yes. Null: too many today. */
  async function ask(from: string, to: string, via: "story" | "code"): Promise<{ friendId: string | null } | null> {
    const already = await Friendship.findOne({ members: { $all: [from, to] } }, { _id: 1 }).lean();
    if (already) return { friendId: String(already._id) };
    const theirs = await FriendRequest.findOne({ from: to, to: from }).lean();
    if (theirs) return { friendId: await accept(from, to, { [to]: shownProfile(theirs) as Profile }) };
    const today = await FriendRequest.countDocuments({ from, at: { $gt: new Date(Date.now() - 24 * 60 * 60_000) } });
    if (today >= ASKS_A_DAY) return null;
    const { name, gender, photo } = profileOf(io, from);
    const { upsertedCount } = await FriendRequest.updateOne(
      { from, to },
      { $setOnInsert: { name, gender, photo, via, at: new Date() } },
      { upsert: true },
    );
    if (upsertedCount) io.to(userRoom(to)).emit("friends_changed");
    return { friendId: null };
  }

  const savingProfile = new Map<string, Promise<void>>();

  /** Someone connected, or changed or hid their profile: their friends see that right away. Never throws. */
  function profileChanged(clientId: string, profile: Profile) {
    // One at a time for each person, so quickly hiding and showing it ends up right.
    const saved = (savingProfile.get(clientId) ?? Promise.resolve())
      .then(() => saveProfile(clientId, profile))
      .catch((err) => console.error("friend profile failed", err))
      .finally(() => {
        if (savingProfile.get(clientId) === saved) savingProfile.delete(clientId);
      });
    savingProfile.set(clientId, saved);
  }

  async function saveProfile(clientId: string, profile: Profile) {
    if (mongoose.connection.readyState === 0) return;
    const now = shownProfile(profile);
    const docs = await Friendship.find({ members: clientId }, { members: 1, profiles: 1 }).lean();
    const outdated = docs.filter((f) => {
      const before = shownProfile((f.profiles as unknown as Record<string, Partial<Profile>> | undefined)?.[clientId]);
      return before.name !== now.name || before.gender !== now.gender || before.photo !== now.photo;
    });
    if (!outdated.length) return;
    await Friendship.updateMany(
      { _id: { $in: outdated.map((f) => f._id) } },
      { $set: { [`profiles.${clientId}`]: now } },
      { timestamps: false }, // not news: the friends list keeps its order
    );
    for (const f of outdated) {
      io.to(userRoom(otherOf(f.members, clientId))).emit("friend_profile", { friendId: String(f._id), ...now });
    }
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
    const docs = await Friendship.find({ members: me }).lean();
    // Newest message (or new friend) first. Not by updatedAt: reading a chat changes that, and would move it up.
    const newest = (f: (typeof docs)[number]) => Math.max(f.lastMessage?.at?.getTime() ?? 0, f.createdAt.getTime());
    docs.sort((a, b) => newest(b) - newest(a));
    const list = await Promise.all(
      docs.map(async (f) => {
        const other = otherOf(f.members, me);
        const reads = (f.reads ?? {}) as Record<string, Date>;
        const profiles = (f.profiles ?? {}) as unknown as Record<string, Partial<Profile>>;
        const unread = await FriendMessage.countDocuments({
          friendshipId: f._id,
          sender: other,
          at: { $gt: reads[me] ?? new Date(0) },
          unsent: { $ne: true },
        });
        return {
          id: String(f._id),
          since: f.createdAt,
          online: isOnline(other),
          ...shownProfile(profiles[other]),
          unread,
          lastMessage: f.lastMessage
            ? { from: f.lastMessage.sender === me ? "me" : "friend", text: f.lastMessage.text, at: f.lastMessage.at }
            : null,
        };
      }),
    );
    res.json(list);
  });

  /** My friend ID, to give to others. */
  router.get("/code", async (req, res) => {
    const me = ownerFrom(req);
    if (!me) return void res.status(400).json({ error: "Missing client id" });
    res.json({ code: await codeOf(me) });
  });

  /** Asks whoever has this friend ID to be friends. */
  router.post("/add", async (req, res) => {
    const me = ownerFrom(req);
    const { code } = (req.body ?? {}) as Record<string, unknown>;
    if (!me || typeof code !== "string") return void res.status(400).json({ error: "bad_code" });
    if (!allowTry(me) || !allowTryFrom(addressOf(req))) return void res.status(429).json({ error: "slow_down" });
    const clean = code.toUpperCase().replace(/[^0-9A-Z]/g, "");
    const them = clean.length === CODE_LENGTH ? await FriendCode.findOne({ code: clean }).lean() : null;
    if (!them || isBlocked(me, them.owner)) return void res.status(404).json({ error: "not_found" });
    if (them.owner === me) return void res.status(400).json({ error: "own_code" });
    const answer = await ask(me, them.owner, "code");
    if (!answer) return void res.status(429).json({ error: "too_many" });
    res.json(answer);
  });

  /** Who wants to be my friend. */
  router.get("/requests", async (req, res) => {
    const me = ownerFrom(req);
    if (!me) return void res.status(400).json({ error: "Missing client id" });
    const docs = await FriendRequest.find({ to: me, declined: { $ne: true } }).sort({ at: -1 }).limit(50).lean();
    res.json(
      docs
        .filter((r) => !isBlocked(me, r.from))
        .map(({ _id, name, gender, photo, via, at }) => ({
          id: String(_id),
          name: name ?? null,
          gender: gender ?? null,
          photo: photo ?? null,
          via: via ?? "story",
          at,
        })),
    );
  });

  router.post("/requests/:id/:answer", async (req, res) => {
    const me = ownerFrom(req);
    const { id, answer } = req.params;
    if (!me || !mongoose.isValidObjectId(id) || !["accept", "decline"].includes(answer)) {
      return void res.status(400).json({ error: "Bad request" });
    }
    const request = await FriendRequest.findOne({ _id: id, to: me, declined: { $ne: true } }).lean();
    if (!request || isBlocked(me, request.from)) return void res.status(404).json({ error: "Not found" });
    if (answer === "accept") {
      return void res.json({ friendId: await accept(me, request.from, { [request.from]: shownProfile(request) as Profile }) });
    }
    await FriendRequest.updateOne({ _id: id }, { $set: { declined: true } });
    io.to(userRoom(me)).emit("friends_changed");
    res.json({ friendId: null });
  });

  router.get("/:id", async (req, res) => {
    const me = ownerFrom(req);
    if (!me) return void res.status(400).json({ error: "Missing client id" });
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return void res.status(404).json({ error: "Friend not found" });
    // Both at once: the database can be far away. The messages only go out to a member.
    const [f, messages] = await Promise.all([
      membership(id, me),
      FriendMessage.find({ friendshipId: id }, { "image.data": 0 })
        .sort({ at: -1, _id: -1 })
        .limit(HISTORY_LIMIT)
        .lean(),
    ]);
    if (!f) return void res.status(404).json({ error: "Friend not found" });
    const other = otherOf(f.members, me);
    // Stories that were answered, for as long as they're up and this person may see them.
    const storyIds = messages.flatMap((m) => m.replyTo?.storyId ?? []);
    const upNow = storyIds.length
      ? await Story.find(
          {
            _id: { $in: storyIds },
            expiresAt: { $gt: new Date() },
            $or: [{ owner: me }, { owner: other, audience: { $ne: "me" } }],
          },
          { thumbKey: 1 },
        ).lean()
      : [];
    const thumbs = new Map(
      await Promise.all(
        upNow.map(async (s) => [String(s._id), s.thumbKey ? await signedUrl(s.thumbKey) : null] as const),
      ),
    );
    const bySource = new Map(messages.filter((m) => m.sourceId).map((m) => [m.sourceId, String(m._id)]));
    const who = (clientId?: string | null) => (clientId === me ? "me" : "friend");
    res.json({
      id: String(f._id),
      since: f.createdAt,
      online: isOnline(other),
      ...shownProfile(f.profiles?.get(other)),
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
              story: m.replyTo.storyId
                ? { id: m.replyTo.storyId, thumb: thumbs.get(m.replyTo.storyId) ?? null }
                : undefined,
            }
          : undefined,
        reactions: m.reactions?.length ? reactionsFor(m.reactions, me) : undefined,
        image: m.image ? { w: m.image.w, h: m.image.h } : undefined,
        unsent: m.unsent || undefined,
      })),
    });
  });

  const allowSave = limitPer(10, 60_000);
  /** Keeps a copy in my saved chats, as much as the chat shows. Photos are only mentioned: they go with the friendship. */
  router.post("/:id/save", async (req, res) => {
    const me = ownerFrom(req);
    if (!me) return void res.status(400).json({ error: "Missing client id" });
    if (!allowSave(me)) return void res.status(429).json({ error: "slow_down" });
    const f = await membership(req.params.id, me);
    if (!f) return void res.status(404).json({ error: "Friend not found" });
    const messages = await FriendMessage.find({ friendshipId: f._id }, { image: 0 })
      .sort({ at: -1, _id: -1 })
      .limit(HISTORY_LIMIT)
      .lean();
    if (!messages.length) return void res.status(409).json({ error: "empty" });
    // Saved chats call the other person "stranger".
    const who = (clientId?: string | null) => (clientId === me ? ("me" as const) : ("stranger" as const));
    const chat = await Chat.findOneAndUpdate(
      { ownerId: me, roomId: friendRoom(String(f._id)) },
      {
        $set: {
          messages: messages.reverse().map((m) => ({
            from: who(m.sender),
            text: m.text,
            at: m.at,
            replyTo: m.replyTo ? { from: who(m.replyTo.sender), text: m.replyTo.text } : undefined,
            reactions: m.reactions?.length
              ? Object.fromEntries(m.reactions.map((r) => [who(r.by), r.emoji]))
              : undefined,
            unsent: m.unsent || undefined,
          })),
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
    res.json({ id: String(chat._id) });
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
    await unfriend(f);
    res.status(204).end();
  });

  /** Ends the friendship, and they never meet again. The other person only sees that it was removed. */
  router.post("/:id/block", async (req, res) => {
    const me = ownerFrom(req);
    if (!me) return void res.status(400).json({ error: "Missing client id" });
    const f = await membership(req.params.id, me);
    if (!f) return void res.status(404).json({ error: "Friend not found" });
    await block(me, otherOf(f.members, me));
    await unfriend(f);
    res.status(204).end();
  });

  const allowReportFrom = limitPer(30, 60 * 60_000);
  /** Stores a report with the recent messages, then blocks them. */
  router.post("/:id/report", async (req, res) => {
    const me = ownerFrom(req);
    const { reason, details } = (req.body ?? {}) as Record<string, unknown>;
    if (!me) return void res.status(400).json({ error: "Missing client id" });
    if (!(REPORT_REASONS as readonly unknown[]).includes(reason)) return void res.status(400).json({ error: "Pick a reason" });
    const f = await membership(req.params.id, me);
    if (!f) return void res.status(404).json({ error: "Friend not found" });
    if (!allowReportFrom(addressOf(req))) return void res.status(429).json({ error: "slow_down" });
    const other = otherOf(f.members, me);
    const recent = await FriendMessage.find({ friendshipId: f._id }, { sender: 1, text: 1, at: 1 })
      .sort({ at: -1, _id: -1 })
      .limit(REPORT_MESSAGES)
      .lean();
    await Report.create({
      reporterId: me,
      reportedId: other,
      roomId: `friend:${f._id}`,
      reason: reason as (typeof REPORT_REASONS)[number],
      details: typeof details === "string" ? details.trim().slice(0, 500) : undefined,
      messages: recent.reverse().map(({ sender, text, at }) => ({ from: sender === me ? "me" : "stranger", text, at })),
    });
    await block(me, other);
    await unfriend(f);
    res.status(204).end();
  });

  /** Deletes the friendship and its whole chat, for both. */
  async function unfriend(f: { _id: mongoose.Types.ObjectId; members: string[] }) {
    const photos = await FriendMessage.find(
      { friendshipId: f._id, "image.key": { $exists: true } },
      { "image.key": 1 },
    ).lean();
    await Promise.all([Friendship.deleteOne({ _id: f._id }), FriendMessage.deleteMany({ friendshipId: f._id })]);
    void removeFiles(photos.map((m) => m.image!.key!));
    changed(f.members[0], f.members[1], null);
    for (const m of f.members) {
      io.to(userRoom(m)).emit("friend_removed", { friendId: String(f._id) });
      io.to(userRoom(m)).emit("friends_changed");
    }
  }

  // ---------- sockets ----------
  const offlineTimers = new Map<string, NodeJS.Timeout>();

  const allowSend = limitPer(10, 3000);
  const allowImage = limitPer(5, 10_000);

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

    type Friendship = NonNullable<Awaited<ReturnType<typeof membership>>>;

    /** Stores a message (text, or a photo with PHOTO_TEXT) and shows it to both people. */
    async function deliver(
      f: Friendship,
      text: string,
      tempId: string,
      replyToId: unknown,
      image?: StoredImage,
      story?: { sender: string; storyId: string; thumb: string | null },
    ) {
      const target =
        typeof replyToId === "string" && mongoose.isValidObjectId(replyToId)
          ? await FriendMessage.findOne({ _id: replyToId, friendshipId: f._id }, { "image.data": 0 }).lean()
          : null;
      const replyTo = target
        ? { messageId: target._id, sender: target.sender, text: target.text.slice(0, QUOTE_MAX) }
        : story && { messageId: undefined, storyId: story.storyId, sender: story.sender, text: STORY_TEXT };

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
          id: replyTo.messageId && String(replyTo.messageId),
          from: replyTo.sender === viewer ? "me" : "friend",
          text: replyTo.text,
          story: story && { id: story.storyId, thumb: story.thumb },
        },
        image: image ? { w: image.w, h: image.h } : undefined,
      });
      const other = otherOf(f.members, me);
      io.to(userRoom(me)).emit("dm", { friendId: String(f._id), msg: { ...viewFor(me), tempId } });
      if (other === me) return;
      io.to(userRoom(other)).emit("dm", { friendId: String(f._id), msg: viewFor(other) });
      const { name } = profileOf(io, me);
      void notify(other, { friendId: String(f._id), since: f.createdAt, name, text }); // the message is already out: nobody waits for this
    }

    socket.on("dm_send", async (payload: unknown) => {
      const { friendId, text: rawText, tempId: rawTempId, replyTo: replyToId, storyId } = (payload ?? {}) as Record<string, unknown>;
      const tempId = typeof rawTempId === "string" ? rawTempId.slice(0, 64) : "";
      const fail = (reason: string) => socket.emit("dm_failed", { friendId, tempId, reason });
      if (typeof rawText !== "string") return;
      const text = rawText.trim().slice(0, MAX_DM_LENGTH);
      if (!text) return fail("empty");
      if (!allowSend(me)) return fail("rate_limited");
      const f = await membership(friendId, me);
      if (!f) return fail("not_friends");
      if (isAbusive(text)) {
        const blocked = abusiveBlock(io, me, otherOf(f.members, me));
        if (blocked) return fail(blocked);
      }
      if (storyId === undefined) return void (await deliver(f, text, tempId, replyToId));
      // An answer to this friend's story: an ordinary message that quotes it.
      const owner = otherOf(f.members, me);
      const up = { owner, audience: { $in: ["friends" as const, "everyone" as const] }, expiresAt: { $gt: new Date() } };
      const s =
        typeof storyId === "string" && mongoose.isValidObjectId(storyId)
          ? await Story.findOne({ _id: storyId, ...up }, { thumbKey: 1 }).lean()
          : null;
      if (!s) return fail("story_gone");
      const thumb = s.thumbKey ? await signedUrl(s.thumbKey) : null;
      await deliver(f, text, tempId, null, undefined, { sender: owner, storyId: String(s._id), thumb });
    });

    /** A photo for a friend: turned into WebP and stored in R2. */
    socket.on("dm_image", async (payload: unknown) => {
      const { friendId, tempId: rawTempId, replyTo: replyToId, ...raw } = (payload ?? {}) as Record<string, unknown>;
      const tempId = typeof rawTempId === "string" ? rawTempId.slice(0, 64) : "";
      const fail = (reason: string) => socket.emit("dm_failed", { friendId, tempId, reason });
      const image = readImage(raw);
      if (typeof image === "string") return fail(image);
      if (!allowImage(me)) return fail("rate_limited");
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
          { _id: messageId, friendshipId: f._id, unsent: { $ne: true } },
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

    const allowUnsend = rateLimiter(15, 3000);

    /** Take back one of my own messages. Answers true once it's done. */
    socket.on("dm_unsend", async (payload: unknown, done: unknown) => {
      const answer = (ok: boolean) => typeof done === "function" && done(ok);
      const { friendId, messageId } = (payload ?? {}) as Record<string, unknown>;
      if (typeof messageId !== "string" || !mongoose.isValidObjectId(messageId) || !allowUnsend()) return answer(false);
      try {
        const f = await membership(friendId, me);
        const msg = f && (await unsend(String(f._id), { _id: messageId }, me));
        if (msg?.sourceId) unsentHere(msg.sourceId, me);
        answer(!!msg);
      } catch (err) {
        console.error("dm_unsend failed", err);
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

  return { router, attach, ask, profileChanged, friendshipOf, makeFriends, keepMessages, markRead, unsendKept };
}
