import { createHash, randomBytes } from "node:crypto";
import express, { type NextFunction, type Request, type Response as Res } from "express";
import mongoose, { type InferSchemaType } from "mongoose";
import sharp from "sharp";
import type { Server, Socket } from "socket.io";
import { ownerFrom, rateLimiter } from "./auth.js";
import { type createFriends, profileOf, userRoom } from "./friends.js";
import { MAX_PIXELS, asWebp, readImage } from "./images.js";
import { addressOf, limitPer } from "./limits.js";
import { REACTIONS } from "./matchmaker.js";
import { FriendRequest } from "./models/FriendRequest.js";
import { Friendship } from "./models/Friendship.js";
import { REPORT_REASONS, Report } from "./models/Report.js";
import { AUDIENCES, Story, StoryMute, type Audience } from "./models/Story.js";
import type { Profile } from "./profile.js";
import { putFile, r2Ready, removeFiles, signedUrl } from "./r2.js";
import { VIDEO_MAX, readVideo } from "./videos.js";

const DAY_MS = 24 * 60 * 60_000;
/** At the same time, per person. */
const MINE_MAX = 20;
/** Strangers sent at a time; more are asked for while scrolling. */
const PAGE = 15;
/** And at most this many when someone who has already scrolled refreshes. */
const REFRESH_MAX = 150;
/** All stories together. R2 is free up to 10 GB and then costs money, so new ones wait once this much is up. */
const STORAGE_MAX = Number(process.env.STORIES_MAX_GB || 5) * 1024 ** 3;
/** This many different people reporting a story hides it from everyone. */
const REPORTS_TO_HIDE = 3;
const THUMB_SIDE = 360;
const SWEEP_MS = 10 * 60_000;
/** Uploads are held in memory while they're checked, so only a few at a time. */
const UPLOADS_AT_ONCE = 4;

type StoryRow = InferSchemaType<typeof Story.schema> & { _id: mongoose.Types.ObjectId };

const isAudience = (a: unknown): a is Audience => (AUDIENCES as readonly unknown[]).includes(a);

/** Groups someone's stories without showing who they are: their real id is a secret. */
const publicId = (owner: string) => createHash("sha256").update(`story:${owner}`).digest("hex").slice(0, 24);

/**
 * Strangers come in a random order. It depends only on the `seed` the browser picked for this visit, so the next page
 * carries on where the last one stopped, without anyone twice.
 */
const place = (seed: string, owner: string) =>
  createHash("sha256").update(`${seed}:${publicId(owner)}`).digest("hex").slice(0, 16);

/** How often each emoji was chosen. Who chose it is never sent. */
const countsOf = (reactions: { emoji?: string | null }[] | undefined) => {
  const counts: Record<string, number> = {};
  for (const { emoji } of reactions ?? []) if (emoji) counts[emoji] = (counts[emoji] ?? 0) + 1;
  return counts;
};

/** Everyone who has this story on screen right now. */
const watchers = (storyId: string) => `story:${storyId}`;

async function view(s: StoryRow) {
  const [url, thumb] = await Promise.all([signedUrl(s.key), s.thumbKey ? signedUrl(s.thumbKey) : null]);
  return { id: String(s._id), kind: s.kind, url, thumb, w: s.w, h: s.h, duration: s.duration ?? null, at: s.at };
}

const thumbOf = (data: Buffer) =>
  sharp(data, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .resize(THUMB_SIDE, THUMB_SIDE, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 70 })
    .toBuffer();

/**
 * Stories: a photo or a video of up to a minute, for friends or for everyone, gone after a day. Browsers shrink them
 * before sending. They're watched straight from R2, through links that stop working after a few hours.
 */
export function createStories(
  io: Server,
  isBlocked: (a: string, b: string) => boolean,
  askFriend: ReturnType<typeof createFriends>["ask"],
) {
  const router = express.Router();

  async function friendsOf(me: string) {
    const docs = await Friendship.find({ members: me }, { members: 1, createdAt: 1 }).lean();
    return new Map(docs.map((f) => [f.members.find((m) => m !== me) ?? me, { friendId: String(f._id), since: f.createdAt }]));
  }

  /** Friends who are online (and my other tabs) refresh their stories. */
  async function tell(owner: string) {
    const people = [owner, ...(await friendsOf(owner)).keys()];
    io.to(people.map(userRoom)).emit("stories_changed");
  }
  const tellLater = (owner: string) => void tell(owner).catch((err) => console.error("stories_changed failed", err));

  // ---------- watching ----------

  const up = () => ({ expiresAt: { $gt: new Date() } });
  const notReported = (me: string) => ({
    [`reports.${REPORTS_TO_HIDE - 1}`]: { $exists: false },
    reports: { $ne: me },
  });

  /** Who I know and who I don't want to see. */
  async function circle(me: string) {
    const [friends, mutes, asked] = await Promise.all([
      friendsOf(me),
      StoryMute.find({ viewer: me }).lean(),
      FriendRequest.distinct("to", { from: me }),
    ]);
    return { friends, muted: mutes.map((m) => m.owner), asked: new Set(asked) };
  }
  type Circle = Awaited<ReturnType<typeof circle>>;

  /** Stories (oldest first) grouped by who they're from. */
  const group = (rows: StoryRow[]) => {
    const byOwner = new Map<string, StoryRow[]>();
    for (const s of rows) byOwner.set(s.owner, [...(byOwner.get(s.owner) ?? []), s]);
    return byOwner;
  };

  async function personView(owner: string, stories: StoryRow[], known: Circle, me: string) {
    const { name, gender, photo } = stories.at(-1)!.author ?? {};
    return {
      id: publicId(owner),
      friend: known.friends.get(owner) ?? null,
      asked: known.asked.has(owner),
      name: name ?? null,
      gender: gender ?? null,
      photo: photo ?? null,
      stories: await Promise.all(
        stories.map(async (s) => ({
          ...(await view(s)),
          myReaction: s.reactions?.find((r) => r.by === me)?.emoji ?? null,
        })),
      ),
    };
  }

  /**
   * Strangers sharing with everyone, in this visit's random order: the ones after `after`. `until` asks again for
   * everything up to there, for a refresh. `next` is where the following page starts, or null at the end.
   */
  async function strangers(me: string, known: Circle, seed: string, after: string, until: string | null) {
    const { friends, muted } = known;
    const shared = { ...up(), ...notReported(me), audience: "everyone" as const };
    const owners = await Story.distinct("owner", { ...shared, owner: { $nin: [me, ...friends.keys(), ...muted] } });
    const line = owners
      .filter((o) => !isBlocked(me, o))
      .map((owner) => ({ owner, at: place(seed, owner) }))
      .filter((o) => o.at > after)
      .sort((a, b) => (a.at < b.at ? -1 : 1));
    const upTo = until === null ? PAGE : line.filter((o) => o.at <= until).length;
    const page = line.slice(0, Math.min(Math.max(upTo, PAGE), REFRESH_MAX));
    const rows = group(await Story.find({ ...shared, owner: { $in: page.map((o) => o.owner) } }).sort({ at: 1 }).lean());
    const people = page.flatMap(({ owner }) => {
      const stories = rows.get(owner);
      return stories ? [personView(owner, stories, known, me)] : []; // gone in the meantime
    });
    return { strangers: await Promise.all(people), next: page.length < line.length ? page.at(-1)!.at : null };
  }

  const PLACE_RE = /^[0-9a-f]{16}$/;
  const placeFrom = (v: unknown) => (typeof v === "string" && PLACE_RE.test(v) ? v : null);
  const seedFrom = (v: unknown) => (typeof v === "string" ? v.slice(0, 40) : "");

  /** Mine, all friends' (newest first) and the first strangers. */
  router.get("/", async (req, res) => {
    const me = ownerFrom(req);
    if (!me) return void res.status(400).json({ error: "Missing client id" });
    res.set("Cache-Control", "no-store");
    if (!r2Ready) return void res.json({ ready: false, mine: [], friends: [], strangers: [], next: null, hidden: 0 });
    const known = await circle(me);
    const { friends, muted } = known;
    const close = [...friends.keys()].filter((f) => f !== me && !muted.includes(f) && !isBlocked(me, f));
    // "end": they had already scrolled to the last one.
    const until = req.query.until === "end" ? "g" : placeFrom(req.query.until);
    const [mine, theirs, others] = await Promise.all([
      Story.find({ ...up(), owner: me }).sort({ at: 1 }).lean(),
      Story.find({ ...up(), ...notReported(me), owner: { $in: close }, audience: { $in: ["friends", "everyone"] } })
        .sort({ at: 1 })
        .lean(),
      // They can choose not to see strangers.
      req.query.strangers === "0"
        ? { strangers: [], next: null }
        : strangers(me, known, seedFrom(req.query.seed), "", until),
    ]);
    const byNewest = [...group(theirs)].sort(([, a], [, b]) => b.at(-1)!.at.getTime() - a.at(-1)!.at.getTime());
    res.json({
      ready: true,
      mine: await Promise.all(
        mine.map(async (s) => ({ ...(await view(s)), audience: s.audience, reactions: countsOf(s.reactions), views: s.views })),
      ),
      friends: await Promise.all(byNewest.map(([owner, stories]) => personView(owner, stories, known, me))),
      ...others,
      hidden: muted.length,
    });
  });

  /** The next strangers. */
  router.get("/strangers", async (req, res) => {
    const me = ownerFrom(req);
    const after = placeFrom(req.query.after);
    if (!me || !after) return void res.status(400).json({ error: "Bad request" });
    res.set("Cache-Control", "no-store");
    if (!r2Ready) return void res.json({ strangers: [], next: null });
    res.json(await strangers(me, await circle(me), seedFrom(req.query.seed), after, null));
  });

  /** A story this person may see (not their own), or null. */
  async function visibleTo(me: string, id: unknown) {
    if (!mongoose.isValidObjectId(id)) return null;
    const s = await Story.findOne({ _id: id as string, expiresAt: { $gt: new Date() }, owner: { $ne: me } }).lean();
    if (!s || s.audience === "me" || isBlocked(me, s.owner)) return null;
    if (s.audience === "friends" && !(await Friendship.exists({ members: { $all: [me, s.owner] } }))) return null;
    return s;
  }

  /** One story, opened from a chat: whoever it's from, with only that one. */
  router.get("/:id", async (req, res) => {
    const me = ownerFrom(req);
    const { id } = req.params;
    if (!me || !mongoose.isValidObjectId(id)) return void res.status(400).json({ error: "Bad request" });
    res.set("Cache-Control", "no-store");
    const own = await Story.findOne({ _id: id, owner: me, ...up() }).lean();
    if (own) {
      const story = { ...(await view(own)), audience: own.audience, reactions: countsOf(own.reactions), views: own.views };
      return void res.json({ mine: true, story });
    }
    const s = await visibleTo(me, id);
    if (!s) return void res.status(404).json({ error: "Not found" });
    res.json({ mine: false, person: await personView(s.owner, [s], await circle(me), me) });
  });

  router.post("/:id/hide", async (req, res) => {
    const me = ownerFrom(req);
    const story = me && (await visibleTo(me, req.params.id));
    if (!story) return void res.status(404).end();
    await StoryMute.updateOne({ viewer: me, owner: story.owner }, {}, { upsert: true });
    res.status(204).end();
  });

  /** Asks the person this story is from to be friends. */
  router.post("/:id/friend", async (req, res) => {
    const me = ownerFrom(req);
    const story = me && (await visibleTo(me, req.params.id));
    if (!story) return void res.status(404).end();
    const answer = await askFriend(me, story.owner, "story");
    if (!answer) return void res.status(429).json({ error: "too_many" });
    res.json(answer);
  });

  /** Show everyone I hid again. */
  router.delete("/hidden", async (req, res) => {
    const me = ownerFrom(req);
    if (!me) return void res.status(400).json({ error: "Missing client id" });
    await StoryMute.deleteMany({ viewer: me });
    res.status(204).end();
  });

  const allowReportFrom = limitPer(30, 60 * 60_000);
  router.post("/:id/report", async (req, res) => {
    const me = ownerFrom(req);
    const { reason, details } = (req.body ?? {}) as Record<string, unknown>;
    if (!(REPORT_REASONS as readonly unknown[]).includes(reason)) return void res.status(400).json({ error: "Pick a reason" });
    const story = me && (await visibleTo(me, req.params.id));
    if (!story) return void res.status(404).end();
    if (!allowReportFrom(addressOf(req))) return void res.status(429).json({ error: "slow_down" });
    if (!story.reports.includes(me)) {
      await Report.create({
        reporterId: me,
        reportedId: story.owner,
        roomId: `story:${story._id}`,
        reason: reason as (typeof REPORT_REASONS)[number],
        details: typeof details === "string" ? details.trim().slice(0, 500) : undefined,
      });
      await Story.updateOne({ _id: story._id }, { $addToSet: { reports: me } });
    }
    res.status(204).end();
  });

  // ---------- live reactions ----------

  function attach(socket: Socket) {
    const me = socket.data.clientId as string;
    const allow = rateLimiter(12, 3000);
    const allowWatch = rateLimiter(40, 5000);
    /** The story on this person's screen. Counted, as they may have moved on before the check is done. */
    let watching: string | null = null;
    let turn = 0;
    /** Reactions are saved one after the other, so the last one tapped is the one that stays. */
    let reacting = Promise.resolve();

    socket.on("story_watch", async (id: unknown) => {
      const mine = ++turn;
      if (watching) void socket.leave(watchers(watching));
      watching = null;
      if (typeof id !== "string" || !mongoose.isValidObjectId(id) || !allowWatch()) return;
      try {
        const theirs = await visibleTo(me, id);
        if (!theirs && !(await Story.exists({ _id: id, owner: me }))) return;
        if (mine !== turn || !socket.connected) return;
        watching = id;
        void socket.join(watchers(id));
        if (theirs) await countView(id);
      } catch (err) {
        console.error("story_watch failed", err);
      }
    });

    /** Each person counts once, however often they look. Only the owner gets the number. */
    async function countView(id: string) {
      const viewer = createHash("sha256").update(`${id}:${me}`).digest("hex").slice(0, 16);
      const s = await Story.findOneAndUpdate(
        { _id: id, viewers: { $ne: viewer } },
        { $push: { viewers: viewer }, $inc: { views: 1 } },
        { returnDocument: "after", projection: { owner: 1, views: 1 } },
      ).lean();
      if (s) io.to(userRoom(s.owner)).emit("story_viewed", { id, views: s.views });
    }

    /** Set my reaction on someone's story, or remove it (emoji null). Everyone watching sees it fly by. */
    socket.on("story_react", (payload: unknown, done: unknown) => {
      const answer = (ok: boolean) => void (typeof done === "function" && done(ok));
      const { id, emoji } = (payload ?? {}) as Record<string, unknown>;
      if (typeof id !== "string" || (emoji !== null && !REACTIONS.includes(emoji as string))) return answer(false);
      if (!allow()) return answer(false);
      reacting = reacting
        .then(() => react(id, emoji as string | null))
        .catch((err) => {
          console.error("story_react failed", err);
          return false;
        })
        .then(answer);
    });

    async function react(id: string, emoji: string | null) {
      if (!(await visibleTo(me, id))) return false;
      // One atomic step, so people reacting at the same moment can't undo each other.
      const others = { $filter: { input: { $ifNull: ["$reactions", []] }, cond: { $ne: ["$$this.by", me] } } };
      const s = await Story.findOneAndUpdate(
        { _id: id },
        [{ $set: { reactions: emoji === null ? others : { $concatArrays: [others, [{ by: me, emoji }]] } } }],
        { returnDocument: "after", updatePipeline: true },
      ).lean();
      if (!s) return false;
      if (emoji) socket.to(watchers(id)).emit("story_reaction", { id, emoji });
      io.to(userRoom(s.owner)).emit("story_reacted", { id, reactions: countsOf(s.reactions) });
      return true;
    }
  }

  // ---------- my own ----------

  /** Who is sending one now, from where, and who can see their stories if they changed that meanwhile. */
  const uploading = new Map<string, { from: string | null; audience?: Audience }>();
  /** Everyone together, so made-up browser ids can't keep the server busy. */
  const allowUpload = rateLimiter(200, 10 * 60_000);
  const allowUploadFrom = limitPer(50, 10 * 60_000);

  /** Before the file is read: is there room for it? */
  async function admit(req: Request, res: Res, next: NextFunction) {
    const me = ownerFrom(req);
    const no = (status: number, error: string) => void res.status(status).json({ error });
    if (!me) return no(400, "Missing client id");
    if (!r2Ready) return no(503, "not_set_up");
    const from = addressOf(req);
    if (uploading.has(me) || uploading.size >= UPLOADS_AT_ONCE) return no(503, "busy");
    // One place can't take all of them.
    const fromHere = from === null ? 0 : [...uploading.values()].filter((u) => u.from === from).length;
    if (fromHere >= UPLOADS_AT_ONCE - 1) return no(503, "busy");
    uploading.set(me, { from });
    res.on("close", () => uploading.delete(me));
    if (!allowUploadFrom(from) || !allowUpload()) return no(429, "rate_limited");
    const [count, [total]] = await Promise.all([
      Story.countDocuments({ ...up(), owner: me }),
      Story.aggregate<{ bytes: number }>([{ $match: up() }, { $group: { _id: null, bytes: { $sum: "$bytes" } } }]),
    ]);
    if (count >= MINE_MAX) return no(409, "too_many");
    if ((total?.bytes ?? 0) > STORAGE_MAX) return no(503, "full");
    next();
  }

  /** Someone's stories all have the same audience. Answers whether any had another one. */
  async function shareAll(owner: string, audience: Audience) {
    const { modifiedCount } = await Story.updateMany({ owner, audience: { $ne: audience } }, { $set: { audience } });
    return modifiedCount > 0;
  }

  const readBody = express.raw({ type: "multipart/form-data", limit: VIDEO_MAX + 512 * 1024 });

  /** Form fields: `file` (photo or MP4), `thumb` (a small picture, for videos) and `audience`, which then also goes for their other stories. */
  router.post("/", admit, readBody, async (req, res) => {
    const me = ownerFrom(req)!;
    const sending = uploading.get(me);
    const no = (status: number, error: string) => void res.status(status).json({ error });
    if (!Buffer.isBuffer(req.body)) return no(400, "bad_file");
    const form = await new Response(new Uint8Array(req.body), { headers: { "Content-Type": req.header("content-type")! } })
      .formData()
      .catch(() => null);
    const part = async (name: string) => {
      const f = form?.get(name);
      return f && typeof f !== "string" ? Buffer.from(await f.arrayBuffer()) : null;
    };
    const asked = form?.get("audience");
    const file = await part("file");
    if (!file || !isAudience(asked)) return no(400, "bad_file");

    const video = await readVideo(file);
    let media: { kind: "image" | "video"; data: Buffer; type: string; ext: string; w: number; h: number; duration?: number };
    let thumb: Buffer | null;
    if (video) {
      media = { kind: "video", data: file, type: "video/mp4", ext: "mp4", ...video };
      const picture = await part("thumb");
      thumb = picture && (await thumbOf(picture).catch(() => null));
    } else {
      const image = readImage({ data: file, w: 1, h: 1 });
      const webp = typeof image === "string" ? null : await asWebp(image).catch(() => null);
      if (!webp) return no(400, "bad_file");
      media = { kind: "image", data: webp.data, type: webp.type, ext: "webp", w: webp.w, h: webp.h };
      thumb = await thumbOf(webp.data);
    }

    const name = `stories/${randomBytes(24).toString("hex")}`;
    const key = `${name}.${media.ext}`;
    const thumbKey = thumb ? `${name}-small.webp` : undefined;
    const keep = "private, max-age=86400";
    try {
      await Promise.all([
        putFile(key, media.data, media.type, keep),
        thumb && thumbKey && putFile(thumbKey, thumb, "image/webp", keep),
      ]);
      const othersChanged = await shareAll(me, sending?.audience ?? asked);
      const audience = sending?.audience ?? asked;
      const at = new Date();
      const s = await Story.create({
        owner: me,
        author: profileOf(io, me),
        audience,
        kind: media.kind,
        key,
        thumbKey,
        bytes: media.data.length + (thumb?.length ?? 0),
        w: media.w,
        h: media.h,
        duration: media.duration,
        at,
        expiresAt: new Date(at.getTime() + DAY_MS),
      });
      res.status(201).json({ ...(await view(s.toObject())), audience, reactions: {}, views: 0 });
      if (othersChanged || audience !== "me") tellLater(me);
    } catch (err) {
      console.error("story upload failed", err);
      void removeFiles(thumbKey ? [key, thumbKey] : [key]);
      no(502, "failed");
    }
  });

  /** Changes who can see this story, and with it all my others. */
  router.patch("/:id", async (req, res) => {
    const me = ownerFrom(req);
    const { audience } = (req.body ?? {}) as Record<string, unknown>;
    if (!me || !isAudience(audience) || !mongoose.isValidObjectId(req.params.id)) return void res.status(400).end();
    if (!(await Story.exists({ _id: req.params.id, owner: me }))) return void res.status(404).end();
    const sending = uploading.get(me);
    if (sending) sending.audience = audience;
    const changed = await shareAll(me, audience);
    res.status(204).end();
    if (changed) tellLater(me);
  });

  router.delete("/:id", async (req, res) => {
    const me = ownerFrom(req);
    if (!me || !mongoose.isValidObjectId(req.params.id)) return void res.status(400).end();
    const s = await Story.findOneAndDelete({ _id: req.params.id, owner: me }).lean();
    res.status(s ? 204 : 404).end();
    if (!s) return;
    void removeFiles(filesOf(s));
    tellLater(me);
  });

  const filesOf = (s: { key: string; thumbKey?: string | null }) => (s.thumbKey ? [s.key, s.thumbKey] : [s.key]);

  // ---------- who they're from ----------

  /** A changed (or hidden) profile also changes on stories already up. */
  async function profileChanged(clientId: string, author: Profile) {
    if (mongoose.connection.readyState !== 1) return;
    await Story.updateMany({ owner: clientId }, { $set: { author } });
  }

  // ---------- after a day ----------

  async function sweep() {
    if (!r2Ready || mongoose.connection.readyState !== 1) return;
    const old = await Story.find({ expiresAt: { $lte: new Date() } }, { key: 1, thumbKey: 1 }).limit(500).lean();
    if (!old.length) return;
    await removeFiles(old.flatMap(filesOf));
    await Story.deleteMany({ _id: { $in: old.map((s) => s._id) } });
  }
  const sweepNow = () => void sweep().catch((err) => console.error("removing old stories failed", err));
  setInterval(sweepNow, SWEEP_MS).unref();

  return { router, attach, profileChanged, sweepNow };
}
