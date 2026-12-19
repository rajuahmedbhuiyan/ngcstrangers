import "dotenv/config";
import http from "node:http";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import { Server, type Socket } from "socket.io";
import { Block } from "./models/Block.js";
import { Chat, friendIdFrom } from "./models/Chat.js";
import { DEV_REPORT_MAX, DEV_REPORT_MIN, DeveloperReport, isContact } from "./models/DeveloperReport.js";
import { Friendship } from "./models/Friendship.js";
import { LiveRoom } from "./models/LiveRoom.js";
import { REPORT_REASONS, Report } from "./models/Report.js";
import { Journal } from "./archive/journal.js";
import { closeInterrupted, writeEntries } from "./archive/store.js";
import { CLIENT_ID_RE, ownerFrom, rateLimiter } from "./auth.js";
import { emailDeveloper } from "./emailDeveloper.js";
import { createFriends, userRoom } from "./friends.js";
import { keepAwake } from "./keepAwake.js";
import {
  addressOf,
  admitConnection,
  countConnections,
  limitEvents,
  limitPer,
  limitRequests,
  tooManyTabs,
} from "./limits.js";
import { isAbusive } from "./moderation/filter.js";
import { abusiveBlock, trackFilterSetting } from "./moderation/optOut.js";
import { trackPhotos } from "./photos.js";
import { trackProfile } from "./profile.js";
import { createPush } from "./push.js";
import { createStories } from "./stories.js";
import { PHOTO_TEXT, readImage } from "./images.js";
import { Matchmaker, type StoredRoom } from "./matchmaker.js";

const PORT = Number(process.env.PORT) || 4000;
const MONGODB_URI = process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/ngcstrangers";
/** Sites allowed to use this server. The live one always is; add others in CLIENT_ORIGIN, separated by commas. */
const CLIENT_ORIGINS = [
  ...new Set([
    "https://ngcstrangers.vercel.app",
    ...(process.env.CLIENT_ORIGIN ?? "http://localhost:3000")
      .split(",")
      .map((s) => s.trim().replace(/\/+$/, ""))
      .filter(Boolean),
  ]),
];

/** Messages on their way to the database. Files here only exist for about a second. */
const JOURNAL_DIR = process.env.JOURNAL_DIR ?? fileURLToPath(new URL("../data/journal", import.meta.url));
const startedAt = new Date();

const MAX_MESSAGE_LENGTH = 1000;
/** "Report to developer": as many as one person can send in a day. */
const DEV_REPORTS_A_DAY = 10;

const app = express();
app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  next();
});
// maxAge: browsers ask permission before each request from another site. Once per address is enough for two hours.
app.use(cors({ origin: CLIENT_ORIGINS, maxAge: 7200 }));
app.use(limitRequests);
app.use(express.json({ limit: "20kb" }));

const server = http.createServer(app);
/** A whole request, story included, must be in by then: nobody can keep one open by sending it very slowly. */
server.requestTimeout = 4 * 60_000;
const io = new Server(server, {
  cors: { origin: CLIENT_ORIGINS },
  allowRequest: admitConnection,
  maxHttpBufferSize: 300 * 1024, // the biggest thing sent live is a photo of 200 KB
});
countConnections(io);
const push = createPush(io, userRoom);
app.use("/api/push", push.router);
const friends = createFriends(
  io,
  (a, b) => matchmaker.isBlocked(a, b),
  block,
  push.notify,
  (a, b, friendId) => matchmaker.friendshipChanged(a, b, friendId),
  (sourceId, sender) => matchmaker.unsentByFriend(sourceId, sender),
);
const matchmaker = new Matchmaker(io, friends, (entry) => journal?.add(entry));
/** These two never meet again: at once here, and after a restart once it's saved. */
async function block(blockerId: string, blockedId: string) {
  matchmaker.addBlock(blockerId, blockedId);
  await Block.updateOne({ blockerId, blockedId }, { $setOnInsert: { blockerId, blockedId } }, { upsert: true });
}
/** Saves every chat to the database in the background. Opened once the port is ours, so no other server shares its files. */
let journal: Journal | null = null;
let journalOpened = () => {};
const journalReady = new Promise<void>((resolve) => (journalOpened = resolve));
app.use("/api/friends", friends.router);
const stories = createStories(io, (a, b) => matchmaker.isBlocked(a, b), friends.ask);
app.use("/api/stories", stories.router);

// ---------- REST: messages to the developer ----------

const allowDevReport = limitPer(20, 10 * 60_000);
app.post("/api/developer-reports", async (req, res) => {
  const owner = ownerFrom(req);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const contact = typeof body.contact === "string" ? body.contact.trim() : "";
  if (!owner || message.length < DEV_REPORT_MIN || message.length > DEV_REPORT_MAX) {
    return void res.status(400).json({ error: "bad_message" });
  }
  if (contact && !isContact(contact)) return void res.status(400).json({ error: "bad_contact" });
  const at = { $gt: new Date(Date.now() - 24 * 60 * 60_000) };
  if ((await DeveloperReport.countDocuments({ owner, at })) >= DEV_REPORTS_A_DAY || !allowDevReport(addressOf(req))) {
    return void res.status(429).json({ error: "too_many" });
  }
  await DeveloperReport.create({ owner, message, contact: contact || undefined });
  void emailDeveloper(message, contact);
  res.status(201).json({ ok: true });
});

// ---------- REST: saved chats ----------

app.get("/health", (_req, res) => {
  res.json({ ok: true, online: online.size });
});

// What a backup code holds, shown before switching to it.
app.get("/api/me", async (req, res) => {
  const ownerId = ownerFrom(req);
  if (!ownerId) return void res.status(400).json({ error: "Missing client id" });
  const [friends, savedChats] = await Promise.all([
    Friendship.countDocuments({ members: ownerId }),
    Chat.countDocuments({ ownerId }),
  ]);
  res.json({ friends, savedChats });
});

app.get("/api/chats", async (req, res) => {
  const ownerId = ownerFrom(req);
  if (!ownerId) return void res.status(400).json({ error: "Missing client id" });
  const chats = await Chat.find({ ownerId })
    .sort({ updatedAt: -1 })
    .select({ messages: { $slice: -1 }, roomId: 1, createdAt: 1, updatedAt: 1 })
    .lean();
  const counts = await Chat.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
    { $match: { ownerId } },
    { $project: { count: { $size: "$messages" } } },
  ]);
  const countById = new Map(counts.map((c) => [String(c._id), c.count]));
  res.json(
    chats.map((c) => ({
      id: String(c._id),
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      friendId: friendIdFrom(c.roomId),
      messageCount: countById.get(String(c._id)) ?? 0,
      lastMessage: c.messages[0] ?? null,
    })),
  );
});

app.get("/api/chats/:id", async (req, res) => {
  const ownerId = ownerFrom(req);
  if (!ownerId) return void res.status(400).json({ error: "Missing client id" });
  if (!mongoose.isValidObjectId(req.params.id)) return void res.status(404).json({ error: "Not found" });
  const chat = await Chat.findOne({ _id: req.params.id, ownerId }).lean();
  if (!chat) return void res.status(404).json({ error: "Not found" });
  const { roomId, createdAt, updatedAt, messages } = chat;
  res.json({ id: String(chat._id), friendId: friendIdFrom(roomId), createdAt, updatedAt, messages });
});

app.delete("/api/chats/:id", async (req, res) => {
  const ownerId = ownerFrom(req);
  if (!ownerId) return void res.status(400).json({ error: "Missing client id" });
  if (!mongoose.isValidObjectId(req.params.id)) return void res.status(404).json({ error: "Not found" });
  const result = await Chat.deleteOne({ _id: req.params.id, ownerId });
  res.status(result.deletedCount ? 204 : 404).end();
});

/** Anything that went wrong above. Says nothing about how the server works inside. */
app.use((err: Error & { status?: number }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) return next(err);
  const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error("request failed", err);
  res.status(status).json({ error: status === 500 ? "server" : "bad_request" });
});

// ---------- Socket.IO: presence, matching, chat ----------

let onlineBroadcastTimer: NodeJS.Timeout | null = null;
/**
 * Who's here, by person: several tabs count once, and someone who reloads is still here (their old connection and
 * the new one overlap, or there's a short gap between them).
 */
const online = new Map<string, { connections: number; leaving?: NodeJS.Timeout }>();
const ONLINE_GRACE_MS = 5000;
let lastBroadcast = 0;

function trackOnline(socket: Socket) {
  const id = socket.data.clientId as string;
  const person = online.get(id) ?? { connections: 0 };
  clearTimeout(person.leaving);
  person.connections++;
  online.set(id, person);
  broadcastOnline();
  socket.on("disconnect", () => {
    if (--person.connections) return;
    person.leaving = setTimeout(() => {
      online.delete(id);
      broadcastOnline();
    }, ONLINE_GRACE_MS).unref();
  });
}

function broadcastOnline() {
  // Batch bursts of connects/disconnects into one update.
  if (onlineBroadcastTimer) return;
  onlineBroadcastTimer = setTimeout(() => {
    onlineBroadcastTimer = null;
    if (online.size === lastBroadcast) return;
    lastBroadcast = online.size;
    io.emit("online", online.size);
  }, 250);
}

io.use((socket, next) => {
  const clientId = socket.handshake.auth?.clientId;
  if (typeof clientId !== "string" || !CLIENT_ID_RE.test(clientId)) {
    return next(new Error("invalid client id"));
  }
  socket.data.clientId = clientId.toLowerCase();
  if (tooManyTabs(io, userRoom(socket.data.clientId))) return next(new Error("too many tabs"));
  // Newer clients answer "still searching?" before being paired.
  socket.data.canCheck = socket.handshake.auth?.canCheck === true;
  next();
});

io.on("connection", (socket) => {
  limitEvents(socket);
  trackOnline(socket);
  socket.emit("online", online.size);

  // Simple flood guard: at most 8 messages per 3 seconds.
  let windowStart = Date.now();
  let sentInWindow = 0;

  push.attach(socket);
  friends.attach(socket);
  stories.attach(socket);
  trackFilterSetting(socket);
  // Whether stranger chats may show that the two are friends. Counts from the next chat on.
  socket.data.hidesFriends = socket.handshake.auth?.hidesFriends === true;
  socket.on("hide_friends", (hide: unknown) => void (socket.data.hidesFriends = hide === true));
  trackPhotos(socket);
  trackProfile(socket, (profile) => {
    matchmaker.updateProfile(socket.id, profile);
    friends.profileChanged(socket.data.clientId, profile);
    stories.profileChanged(socket.data.clientId, profile).catch((err) => console.error("story profile failed", err));
  });
  friends.profileChanged(socket.data.clientId, socket.data.profile); // may have changed while they were away

  socket.on("find", () => void matchmaker.find(socket));
  socket.on("friend_respond", (yes: unknown) => void matchmaker.friendRespond(socket.id, yes === true));
  socket.on("cancel", () => matchmaker.cancel(socket.id));
  socket.on("leave", (forGood: unknown) => matchmaker.leave(socket.id, forGood === true));
  socket.on("typing", (isTyping: unknown) => matchmaker.typing(socket.id, isTyping === true));

  socket.on("message", (payload: unknown) => {
    const { text: rawText, tempId: rawTempId, replyTo } = (payload ?? {}) as Record<string, unknown>;
    if (typeof rawText !== "string") return;
    const tempId = typeof rawTempId === "string" ? rawTempId.slice(0, 64) : "";
    const replyToId = typeof replyTo === "string" ? replyTo.slice(0, 64) : null;
    const fail = (reason: string) => socket.emit("message_failed", { tempId, reason });

    const text = rawText.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!text) return void fail("empty");
    const now = Date.now();
    if (now - windowStart > 3000) {
      windowStart = now;
      sentInWindow = 0;
    }
    if (++sentInWindow > 8) return void fail("rate_limited");
    if (isAbusive(text)) {
      const partner = matchmaker.partnerInfo(socket.id)?.partnerClientId;
      const blocked = partner ? abusiveBlock(io, socket.data.clientId, partner) : "abusive";
      if (blocked) return void fail(blocked);
    }
    if (!matchmaker.message(socket.id, text, tempId, replyToId)) fail("not_in_chat");
  });

  // A photo: relayed and kept in memory only while the chat lasts, never stored.
  const allowImage = rateLimiter(4, 10_000);
  socket.on("image", (payload: unknown) => {
    const { tempId: rawTempId, replyTo, ...raw } = (payload ?? {}) as Record<string, unknown>;
    const tempId = typeof rawTempId === "string" ? rawTempId.slice(0, 64) : "";
    const fail = (reason: string) => socket.emit("message_failed", { tempId, reason });
    const image = readImage(raw);
    if (typeof image === "string") return void fail(image);
    if (!allowImage()) return void fail("rate_limited");
    const replyToId = typeof replyTo === "string" ? replyTo.slice(0, 64) : null;
    if (!matchmaker.message(socket.id, PHOTO_TEXT, tempId, replyToId, image)) fail("not_in_chat");
  });

  socket.on("get_image", (messageId: unknown, ack: unknown) => {
    if (typeof ack !== "function") return;
    ack(typeof messageId === "string" ? matchmaker.getImage(socket.id, messageId) : null);
  });

  socket.on("seen", (messageId: unknown) => {
    if (typeof messageId === "string") matchmaker.seen(socket.id, messageId);
  });

  socket.on("react", (payload: unknown) => {
    const { messageId, emoji } = (payload ?? {}) as Record<string, unknown>;
    if (typeof messageId !== "string") return;
    matchmaker.react(socket.id, messageId, typeof emoji === "string" ? emoji : null);
  });

  socket.on("unsend", (messageId: unknown, ack: unknown) => {
    const ok = typeof messageId === "string" && matchmaker.unsend(socket.id, messageId);
    if (typeof ack === "function") ack(ok);
  });

  // A reloaded / reconnected tab asks to get back into its chat.
  socket.on("resume", async (token: unknown, ack: unknown) => {
    if (typeof ack !== "function") return;
    if (typeof token !== "string") return ack(null);
    await bringBack(token);
    if (socket.connected) ack(matchmaker.resume(socket, token));
  });

  // The Reconnect button, after a dropped connection ended the chat.
  socket.on("reconnect_chat", async (token: unknown, ack: unknown) => {
    if (typeof ack !== "function") return;
    if (typeof token !== "string") return ack({ error: "gone" });
    await bringBack(token);
    if (socket.connected) ack(matchmaker.reconnect(socket, token));
  });

  // Block: end the chat and never match these two again.
  socket.on("block", async (ack: unknown) => {
    const reply = typeof ack === "function" ? (ack as (r: unknown) => void) : () => {};
    const info = matchmaker.partnerInfo(socket.id);
    if (!info) return reply({ ok: false, error: "No stranger to block" });
    block(info.myClientId, info.partnerClientId).catch((err) => console.error("block save failed", err));
    matchmaker.leave(socket.id);
    reply({ ok: true });
  });

  // Report: store it with recent messages as evidence, then block + end the chat.
  socket.on("report", async (payload: unknown, ack: unknown) => {
    const reply = typeof ack === "function" ? (ack as (r: unknown) => void) : () => {};
    const { reason, details } = (payload ?? {}) as Record<string, unknown>;
    if (typeof reason !== "string" || !(REPORT_REASONS as readonly string[]).includes(reason)) {
      return reply({ ok: false, error: "Pick a reason" });
    }
    const info = matchmaker.partnerInfo(socket.id);
    const transcript = matchmaker.transcriptFor(socket.id);
    if (!info || !transcript) return reply({ ok: false, error: "No stranger to report" });
    try {
      await Report.create({
        reporterId: info.myClientId,
        reportedId: info.partnerClientId,
        roomId: info.roomId,
        reason: reason as (typeof REPORT_REASONS)[number],
        details: typeof details === "string" ? details.trim().slice(0, 500) : undefined,
        messages: transcript.messages.slice(-100).map(({ from, text, at }) => ({ from, text, at })),
      });
    } catch (err) {
      console.error("report save failed", err);
      return reply({ ok: false, error: "Could not send report. Try again." });
    }
    block(info.myClientId, info.partnerClientId).catch((err) => console.error("block save failed", err));
    matchmaker.leave(socket.id);
    reply({ ok: true });
  });

  socket.on("save", async (ack: unknown) => {
    const reply = typeof ack === "function" ? (ack as (r: unknown) => void) : () => {};
    const transcript = matchmaker.transcriptFor(socket.id);
    if (!transcript || transcript.messages.length === 0) {
      return reply({ ok: false, error: "Nothing to save yet" });
    }
    try {
      const chat = await Chat.findOneAndUpdate(
        { ownerId: socket.data.clientId, roomId: transcript.roomId },
        { $set: { messages: transcript.messages } },
        { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
      );
      reply({ ok: true, id: String(chat._id) });
    } catch (err) {
      console.error("save failed", err);
      reply({ ok: false, error: "Could not save chat" });
    }
  });

  socket.on("disconnect", () => {
    matchmaker.disconnect(socket.id);
  });
});

// ---------- Restarts: open chats are put away on shutdown and picked up again when someone returns ----------

let bringingBack: Promise<unknown> = Promise.resolve();

/** If this chat was put away by a restart, load it. One at a time, as both people usually return together. */
function bringBack(token: string): Promise<unknown> {
  if (matchmaker.has(token) || mongoose.connection.readyState === 0) return Promise.resolve();
  const load = async () => {
    if (matchmaker.has(token)) return;
    const doc = await LiveRoom.findOneAndDelete({ tokens: token }).lean();
    if (doc) matchmaker.restore(doc.data as StoredRoom);
  };
  const timeout = new Promise((resolve) => setTimeout(resolve, 5000));
  bringingBack = bringingBack.then(() =>
    Promise.race([load().catch((err) => console.error("restoring a chat failed", err)), timeout]),
  );
  return bringingBack;
}

/** A database problem in the middle of something: say so, and keep everyone's chats going. */
process.on("unhandledRejection", (err) => console.error("Unexpected problem:", err));

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  setTimeout(() => process.exit(0), 4000).unref();
  io.close(); // clients reconnect by themselves
  const rooms = matchmaker.snapshot();
  const saved = journal?.finish().catch((err) => console.error("saving chat history failed", err));
  try {
    if (rooms.length && mongoose.connection.readyState === 1) {
      await LiveRoom.insertMany(rooms.map((r) => ({ tokens: r.seats.map((s) => s.token), data: r })));
    }
  } catch (err) {
    console.error("storing open chats failed", err);
  }
  await saved;
  process.exit(0);
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

// ---------- Start ----------

mongoose
  // Atlas gives a connection string without a database name; without one, everything would land in "test".
  .connect(MONGODB_URI, /^[^/]+\/\/[^/]+\/[^?]/.test(MONGODB_URI) ? {} : { dbName: "ngcstrangers" })
  .then(async () => {
    console.log(`MongoDB connected (${mongoose.connection.host}/${mongoose.connection.name})`);
    const blocks = await Block.find({}, { blockerId: 1, blockedId: 1 }).lean();
    for (const b of blocks) matchmaker.addBlock(b.blockerId, b.blockedId);
    if (blocks.length) console.log(`Loaded ${blocks.length} blocks`);
    stories.sweepNow();
    await journalReady;
    await journal?.recovered;
    await closeInterrupted(startedAt);
  })
  .catch((err) => console.error("MongoDB connection failed (chat still works, saving won't):", err.message));

server.listen(PORT, () => {
  journal = new Journal({ dir: JOURNAL_DIR, write: writeEntries });
  journalOpened();
  console.log(`ngcstrangers server on http://localhost:${PORT}`);
  console.log(`Allowed origins: ${CLIENT_ORIGINS.join(", ")}`);
  keepAwake();
});
