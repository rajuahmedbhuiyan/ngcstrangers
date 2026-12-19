import { randomBytes, randomUUID } from "node:crypto";
import type { Server, Socket } from "socket.io";
import type { ConversationState, Entry } from "./archive/types.js";
import type { SharedMessage } from "./friends.js";
import type { Image } from "./images.js";
import type { Profile } from "./profile.js";

export const REACTIONS = ["😂", "❤️", "😮", "😢", "😠", "👍"];

/** How long a chat waits for someone who dropped (reload, flaky network) before ending. */
const GRACE_MS = Number(process.env.CHAT_GRACE_MS) || 15_000;
/** How long someone waiting in line has to answer "still there?" before they count as gone. */
const STILL_THERE_MS = 3000;
/** When only the person you just left is waiting, how long to hold out for someone else before pairing you again. */
const SAME_PERSON_WAIT_MS = Number(process.env.SAME_PERSON_WAIT_MS) || 5000;
/** How long people who chatted count as having met: others come first when searching. */
const MET_TTL_MS = 30 * 60_000;
/** How long an ended chat can still be reopened (after a reload) and saved. */
const ENDED_ROOM_TTL_MS = 10 * 60_000;
const MAX_ROOM_MESSAGES = 2000;
/** All photos in open chats together stay under this; the oldest are dropped first. */
const IMAGE_MEMORY_MAX = Number(process.env.IMAGE_MEMORY_MB || 80) * 1024 * 1024;
export const QUOTE_MAX = 160;
/** What's left of a message that was taken back, also in replies that quote it. */
export const UNSENT_TEXT = "This message was unsent";
/** Both people must send this many messages before "Stay in touch" is suggested (anyone can ask sooner). */
const FRIEND_MIN_MESSAGES = Number(process.env.FRIEND_MIN_MESSAGES) || 10;

type From = "me" | "stranger";

const NO_PROFILE: Profile = { name: null, gender: null, photo: null };
const sameProfile = (a: Profile, b: Profile) => a.name === b.name && a.gender === b.gender && a.photo === b.photo;
type EndReason = "left" | "disconnected";

/** One person's seat in one chat. Survives reloads via its secret token. */
interface Participant {
  token: string;
  clientId: string;
  socketId: string | null; // null while away (reloading / reconnecting)
  room: Room;
  graceTimer: NodeJS.Timeout | null;
  /** Name / gender / photo they chose to show (all optional). */
  profile: Profile;
  /** Doesn't want a stranger chat to show that the two are friends. One of them is enough: then neither is told. */
  hidesFriends: boolean;
}

interface RoomMessage {
  id: string;
  /** The sender's own id for it, so a reconnecting sender can tell what got through. */
  tempId: string;
  sender: Participant;
  text: string;
  at: number;
  replyTo: { id: string; sender: Participant; text: string } | null;
  reactions: Map<Participant, string>;
  /** Taken back by who sent it. `text` is just a placeholder then. */
  unsent?: boolean;
  /**
   * A photo, kept only in memory while the chat exists: never written to the database or to disk
   * (`text` holds a placeholder for those). `data` is dropped when memory runs short or the room goes.
   */
  image?: Omit<Image, "data"> & { data: Buffer | null };
}

interface Room {
  id: string;
  startedAt: number;
  members: [Participant, Participant];
  messages: RoomMessage[];
  byId: Map<string, RoomMessage>;
  /** reader -> id of the latest partner message they've seen */
  seenBy: Map<Participant, string>;
  /** `bothAway`: neither person was connected when it ended. */
  ended: { by: Participant; reason: EndReason; at: number; bothAway: boolean } | null;
  /** Drops the room a while after it ended. */
  cleanup: NodeJS.Timeout | null;
  sentCount: Map<Participant, number>;
  friend: { eligible: boolean; wants: Set<Participant>; declined: Set<Participant>; friendId: string | null };
}

/** A room as plain data. People are 0 or 1, their place in `members`. */
export interface StoredRoom {
  id: string;
  startedAt: number;
  seats: { token: string; clientId: string; present: boolean; profile?: Profile; hidesFriends?: boolean }[];
  messages: {
    id: string;
    tempId: string;
    by: number;
    text: string;
    at: number;
    replyTo: { id: string; by: number; text: string } | null;
    reactions: { by: number; emoji: string }[];
    unsent?: boolean;
  }[];
  seen: (string | null)[];
  ended: { by: number; reason: EndReason; at: number; bothAway: boolean } | null;
  sent: number[];
  friend: { eligible: boolean; wants: number[]; declined: number[]; friendId: string | null };
}

export interface MatchmakerHooks {
  /** The id of their friendship, or null when they aren't friends. */
  friendshipOf: (a: string, b: string) => Promise<string | null>;
  /** Persist a friendship and the chat so far once both said yes; returns its id. */
  makeFriends: (a: string, b: string, history: SharedMessage[]) => Promise<string>;
  /** Add or update messages of a chat whose two people are already friends. */
  keepMessages: (friendId: string, messages: SharedMessage[]) => Promise<void>;
  markRead: (friendId: string, clientId: string) => Promise<void>;
  /** Takes back a message that was also kept in the friend chat. */
  unsendKept: (friendId: string, sourceId: string, sender: string) => Promise<void>;
}

const toShared = (m: RoomMessage): SharedMessage => ({
  sourceId: m.id,
  sender: m.sender.clientId,
  text: m.text,
  at: new Date(m.at),
  replyTo: m.replyTo ? { sourceId: m.replyTo.id, sender: m.replyTo.sender.clientId, text: m.replyTo.text } : undefined,
  reactions: [...m.reactions].map(([p, emoji]) => ({ by: p.clientId, emoji })),
  ...(m.unsent && { unsent: true }),
});

/**
 * Server-side matching and chat state. Node runs this on one thread, so two people
 * can never be paired with the same stranger.
 */
export class Matchmaker {
  private waiting: string[] = [];
  private bySocket = new Map<string, Participant>();
  private byToken = new Map<string, Participant>();
  /** clientId -> clientIds they must never be matched with (either side blocked). */
  private blocks = new Map<string, Set<string>>();
  /** clientId -> who they chatted with lately, the latest last. The numbers count up with every pair made. */
  private met = new Map<string, Map<string, number>>();
  private pairCount = 0;

  constructor(
    private io: Server,
    private hooks: MatchmakerHooks,
    /** Records what happens in chats for the database. Must return right away. */
    private record: (entry: Entry) => void,
  ) {}

  // ---------- matching ----------

  /**
   * Pairs this socket with someone waiting, or puts it in line. Before pairing, the waiting person is asked
   * whether they're still there: a phone that locked or lost signal keeps a dead connection in line for up to
   * ~45s (until the heartbeat notices), and pairing with it leaves the other person stuck on "reconnecting".
   *
   * New people come first, then whoever was met longest ago. The person just left (skipped) comes last, see `nextFor`.
   */
  async find(socket: Socket) {
    this.removeFromQueue(socket.id);
    this.release(socket.id);
    const gen = this.bumpSearch(socket.id);
    await this.search(socket, gen, false);
  }

  /** `anyone`: also take the person they just left, because nobody else came. */
  private async search(socket: Socket, gen: number, anyone: boolean) {
    for (;;) {
      const partnerIndex = this.nextFor(socket, anyone);
      if (partnerIndex === -1) {
        this.waiting.push(socket.id);
        socket.emit("waiting");
        if (!anyone && this.nextFor(socket, true) !== -1) this.settleLater(socket, gen);
        return;
      }

      // Out of the line while we ask, so nobody else takes them meanwhile.
      const [partnerSocketId] = this.waiting.splice(partnerIndex, 1);
      const partnerSocket = this.io.sockets.sockets.get(partnerSocketId)!;
      const partnerGen = this.searches.get(partnerSocketId);
      const alive = await this.stillSearching(partnerSocket);
      const partnerStillWaiting = alive && partnerSocket.connected && this.searches.get(partnerSocketId) === partnerGen;

      // I cancelled, left or searched again while we were asking: put them back where they were.
      if (!socket.connected || this.searches.get(socket.id) !== gen) {
        if (partnerStillWaiting && !this.waiting.includes(partnerSocketId)) this.waiting.unshift(partnerSocketId);
        return;
      }
      if (partnerStillWaiting) return this.pair(partnerSocket, socket);
      // Gone (or no longer searching): try the next person.
    }
  }

  /** Place in line of the best person for this socket, or -1. Without `anyone`, not the person they just left. */
  private nextFor(socket: Socket, anyone: boolean) {
    const me = socket.data.clientId as string;
    let best = -1;
    let bestMet = Infinity;
    this.waiting.forEach((id, i) => {
      const s = this.io.sockets.sockets.get(id);
      const them = s?.data.clientId as string;
      // Skip stale sockets and the same person in another tab.
      if (!s?.connected || them === me || this.isBlocked(me, them)) return;
      if (!anyone && this.justMet(me, them) && this.othersOnline(me, them)) return;
      const metAt = this.met.get(me)?.get(them) ?? 0;
      if (metAt < bestMet) {
        best = i;
        bestMet = metAt;
      }
    });
    return best;
  }

  /** Only the person they just left is in line: pair them after all if nobody else turns up in a while. */
  private settleLater(socket: Socket, gen: number) {
    setTimeout(() => {
      if (!socket.connected || this.searches.get(socket.id) !== gen || this.bySocket.has(socket.id)) return;
      // Someone is asking them "still there?" right now: look again later, in case that comes to nothing.
      if (!this.waiting.includes(socket.id)) return this.settleLater(socket, gen);
      if (this.nextFor(socket, true) === -1) return;
      this.removeFromQueue(socket.id);
      void this.search(socket, gen, true);
    }, SAME_PERSON_WAIT_MS).unref();
  }

  /** Whether they just left each other: neither has chatted with anyone else since. */
  private justMet(a: string, b: string) {
    const latest = (id: string) => [...(this.met.get(id)?.keys() ?? [])].at(-1);
    return latest(a) === b && latest(b) === a;
  }

  private othersOnline(a: string, b: string) {
    for (const s of this.io.sockets.sockets.values()) {
      if (s.connected && s.data.clientId !== a && s.data.clientId !== b) return true;
    }
    return false;
  }

  private rememberMet(a: string, b: string) {
    const at = ++this.pairCount;
    for (const [x, y] of [
      [a, b],
      [b, a],
    ]) {
      const people = this.met.get(x) ?? new Map<string, number>();
      people.delete(y); // so it goes to the end
      people.set(y, at);
      this.met.set(x, people);
      setTimeout(() => {
        if (people.get(y) === at) people.delete(y);
        if (!people.size && this.met.get(x) === people) this.met.delete(x);
      }, MET_TTL_MS).unref();
    }
  }

  private pair(partnerSocket: Socket, socket: Socket) {
    this.rememberMet(partnerSocket.data.clientId as string, socket.data.clientId as string);
    const room = {
      id: randomUUID(),
      startedAt: Date.now(),
      messages: [],
      byId: new Map(),
      seenBy: new Map(),
      ended: null,
      cleanup: null,
      sentCount: new Map(),
      friend: { eligible: false, wants: new Set(), declined: new Set(), friendId: null },
    } as unknown as Room;
    const seat = (s: Socket): Participant => ({
      token: randomBytes(24).toString("base64url"),
      clientId: s.data.clientId as string,
      socketId: s.id,
      room,
      graceTimer: null,
      profile: (s.data.profile as Profile | undefined) ?? NO_PROFILE,
      hidesFriends: s.data.hidesFriends === true,
    });
    room.members = [seat(partnerSocket), seat(socket)];
    for (const p of room.members) {
      this.bySocket.set(p.socketId!, p);
      this.byToken.set(p.token, p);
      this.io.to(p.socketId!).emit("matched", { roomId: room.id, token: p.token, partner: this.partnerOf(p).profile });
    }
    const [a, b] = room.members;
    if (a.hidesFriends || b.hidesFriends) return;
    this.hooks
      .friendshipOf(a.clientId, b.clientId)
      .then((friendId) => friendId && !room.friend.friendId && !room.ended && this.setFriends(room, friendId))
      .catch((err) => console.error("friendshipOf failed", err));
  }

  cancel(socketId: string) {
    this.removeFromQueue(socketId);
    this.bumpSearch(socketId);
  }

  /** Each search gets a number, so a slow "still there?" check can tell it was cancelled or restarted. */
  private searches = new Map<string, number>();
  private bumpSearch(socketId: string) {
    const gen = (this.searches.get(socketId) ?? 0) + 1;
    this.searches.set(socketId, gen);
    return gen;
  }

  /**
   * Asks a waiting socket whether it's still searching. No answer in time means a dead (or frozen) connection:
   * it gets dropped, and the browser reconnects and searches again once it's back.
   * Older clients can't answer: for them, being connected has to do.
   */
  private stillSearching(s: Socket): Promise<boolean> {
    if (!s.connected) return Promise.resolve(false);
    if (s.data.canCheck !== true) return Promise.resolve(true);
    return new Promise((resolve) => {
      s.timeout(STILL_THERE_MS).emit("still_searching", (err: Error | null, yes: unknown) => {
        if (err) {
          s.disconnect(true);
          return resolve(false);
        }
        resolve(yes === true);
      });
    });
  }

  /**
   * Ends the current chat; the seat stays reopenable for a while (so it can still be saved).
   * `forGood`: they left the chat page, so drop the seat too.
   */
  leave(socketId: string, forGood = false) {
    const p = this.bySocket.get(socketId);
    if (!p) return;
    this.end(p, "left");
    if (forGood) this.forget(p);
  }

  disconnect(socketId: string) {
    this.removeFromQueue(socketId);
    this.searches.delete(socketId);
    const p = this.bySocket.get(socketId);
    if (!p) return;
    this.bySocket.delete(socketId);
    p.socketId = null;
    if (p.room.ended) return;
    this.emitTo(this.partnerOf(p), "partner_away");
    this.startGrace(p, GRACE_MS);
  }

  /** End the chat if this person doesn't come back in time. */
  private startGrace(p: Participant, ms: number) {
    p.graceTimer = setTimeout(() => {
      p.graceTimer = null;
      this.end(p, "disconnected");
    }, ms);
  }

  /** Re-attach a (reloaded) tab to its chat. Returns the chat as this person sees it, or null. */
  resume(socket: Socket, token: string) {
    const p = this.byToken.get(token);
    if (!p || p.clientId !== socket.data.clientId) return null;

    this.removeFromQueue(socket.id);
    const current = this.bySocket.get(socket.id);
    if (current && current !== p) this.release(socket.id);

    if (p.socketId && p.socketId !== socket.id) {
      // Same chat open in another tab (e.g. a duplicated tab): the newest one wins.
      this.io.to(p.socketId).emit("session_taken");
      this.bySocket.delete(p.socketId);
    }
    if (p.graceTimer) {
      clearTimeout(p.graceTimer);
      p.graceTimer = null;
    }
    p.socketId = socket.id;
    this.bySocket.set(socket.id, p);

    const partner = this.partnerOf(p);
    if (!p.room.ended) {
      this.emitTo(partner, "partner_back");
      // They may have changed their name while away.
      const profile = socket.data.profile as Profile | undefined;
      if (profile && !sameProfile(profile, p.profile)) {
        p.profile = profile;
        this.emitTo(partner, "partner_profile", profile);
      }
    }

    const { room } = p;
    return {
      roomId: room.id,
      ended: room.ended ? { byMe: room.ended.by === p || room.ended.bothAway, reason: room.ended.reason } : null,
      messages: room.messages.map((m) => this.view(m, p)),
      seenUpTo: room.seenBy.get(partner) ?? null,
      partnerAway: !room.ended && partner.socketId === null,
      friend: this.friendStateFor(p),
      partner: partner.profile,
    };
  }

  /**
   * "Reconnect" after a dropped connection ended the chat: reopens it if the other person is still there.
   * "away" = they dropped too and may come back, "gone" = there's nothing to go back to.
   */
  reconnect(socket: Socket, token: string) {
    const p = this.byToken.get(token);
    if (!p || p.clientId !== socket.data.clientId) return { error: "gone" as const };
    const { room } = p;
    if (room.ended) {
      const partner = this.partnerOf(p);
      const movedOn = this.byToken.get(partner.token) !== partner;
      if (room.ended.reason !== "disconnected" || movedOn || this.isBlocked(p.clientId, partner.clientId)) {
        return { error: "gone" as const };
      }
      if (!partner.socketId) return { error: "away" as const };
      room.ended = null;
      if (room.cleanup) clearTimeout(room.cleanup);
      room.cleanup = null;
      this.recordConversation(room);
      this.emitTo(partner, "partner_returned");
    }
    return { chat: this.resume(socket, token) };
  }

  // ---------- surviving a server restart ----------

  has(token: string) {
    return this.byToken.has(token);
  }

  /** Every room someone could still come back to, as plain data. */
  snapshot(): StoredRoom[] {
    const rooms = new Set([...this.byToken.values()].map((p) => p.room));
    return [...rooms].map((room) => {
      const n = (p: Participant) => room.members.indexOf(p);
      return {
        id: room.id,
        startedAt: room.startedAt,
        seats: room.members.map((p) => ({
          token: p.token,
          clientId: p.clientId,
          present: this.byToken.has(p.token),
          profile: p.profile,
          hidesFriends: p.hidesFriends,
        })),
        messages: room.messages.map((m) => ({
          id: m.id,
          tempId: m.tempId,
          by: n(m.sender),
          text: m.text,
          at: m.at,
          replyTo: m.replyTo && { id: m.replyTo.id, by: n(m.replyTo.sender), text: m.replyTo.text },
          reactions: [...m.reactions].map(([p, emoji]) => ({ by: n(p), emoji })),
          unsent: m.unsent,
        })),
        seen: room.members.map((p) => room.seenBy.get(p) ?? null),
        ended: room.ended && { ...room.ended, by: n(room.ended.by) },
        sent: room.members.map((p) => room.sentCount.get(p) ?? 0),
        friend: {
          eligible: room.friend.eligible,
          wants: [...room.friend.wants].map(n),
          declined: [...room.friend.declined].map(n),
          friendId: room.friend.friendId,
        },
      };
    });
  }

  /** Bring a stored room back. Both people start as away and have a while to return. */
  restore(stored: StoredRoom) {
    const room = {
      id: stored.id,
      startedAt: stored.startedAt ?? stored.messages[0]?.at ?? Date.now(),
      ended: null,
      cleanup: null,
    } as unknown as Room;
    const members = stored.seats.map((s): Participant => ({
      token: s.token,
      clientId: s.clientId,
      socketId: null,
      room,
      graceTimer: null,
      profile: s.profile ?? NO_PROFILE,
      hidesFriends: s.hidesFriends === true,
    }));
    room.members = [members[0], members[1]];
    room.messages = stored.messages.map((m) => ({
      id: m.id,
      tempId: m.tempId,
      sender: members[m.by],
      text: m.text,
      at: m.at,
      replyTo: m.replyTo && { id: m.replyTo.id, sender: members[m.replyTo.by], text: m.replyTo.text },
      reactions: new Map(m.reactions.map((r) => [members[r.by], r.emoji])),
      unsent: m.unsent,
    }));
    room.byId = new Map(room.messages.map((m) => [m.id, m]));
    room.seenBy = new Map(stored.seen.flatMap((id, i) => (id ? [[members[i], id] as const] : [])));
    room.sentCount = new Map(stored.sent.map((count, i) => [members[i], count]));
    room.friend = {
      eligible: stored.friend.eligible,
      wants: new Set(stored.friend.wants.map((i) => members[i])),
      declined: new Set(stored.friend.declined.map((i) => members[i])),
      friendId: stored.friend.friendId,
    };
    members.forEach((p, i) => {
      if (stored.seats[i].present) this.byToken.set(p.token, p);
    });
    if (stored.ended) {
      room.ended = { ...stored.ended, by: members[stored.ended.by] };
      this.scheduleCleanup(room);
    } else {
      members.forEach((p) => this.startGrace(p, GRACE_MS * 2));
    }
  }

  // ---------- photos (memory only) ----------

  private heldImages: RoomMessage[] = [];
  private imageBytes = 0;

  private holdImage(m: RoomMessage) {
    this.heldImages.push(m);
    this.imageBytes += m.image!.data!.length;
    while (this.imageBytes > IMAGE_MEMORY_MAX && this.heldImages.length) this.dropImage(this.heldImages.shift()!);
  }

  private dropImage(m: RoomMessage) {
    if (!m.image?.data) return;
    this.imageBytes -= m.image.data.length;
    m.image.data = null;
    if (this.heldImages.length > 200) this.heldImages = this.heldImages.filter((h) => h.image?.data);
  }

  /** A photo from this socket's chat, or null once it's gone. */
  getImage(socketId: string, messageId: string) {
    const m = this.bySocket.get(socketId)?.room.byId.get(messageId);
    return m?.image?.data ? { type: m.image.type, data: m.image.data } : null;
  }

  // ---------- safety ----------

  addBlock(a: string, b: string) {
    for (const [x, y] of [
      [a, b],
      [b, a],
    ]) {
      if (!this.blocks.has(x)) this.blocks.set(x, new Set());
      this.blocks.get(x)!.add(y);
    }
  }

  isBlocked(a: string, b: string) {
    return this.blocks.get(a)?.has(b) ?? false;
  }

  /** Who this socket is (or was just) chatting with, for block/report. Never sent to clients. */
  partnerInfo(socketId: string) {
    const p = this.bySocket.get(socketId);
    if (!p) return null;
    return { myClientId: p.clientId, partnerClientId: this.partnerOf(p).clientId, roomId: p.room.id };
  }

  // ---------- chat ----------

  /** Someone changed their name, gender or photo: the person they're chatting with sees it right away. */
  updateProfile(socketId: string, profile: Profile) {
    const p = this.bySocket.get(socketId);
    if (!p || p.room.ended || sameProfile(p.profile, profile)) return;
    p.profile = profile;
    this.emitTo(this.partnerOf(p), "partner_profile", profile);
  }

  message(socketId: string, text: string, tempId: string, replyToId: string | null, image?: Image): boolean {
    const p = this.bySocket.get(socketId);
    if (!p || p.room.ended) return false;
    const { room } = p;
    const target = replyToId ? room.byId.get(replyToId) : undefined;
    const msg: RoomMessage = {
      id: randomUUID(),
      tempId,
      sender: p,
      text,
      at: Date.now(),
      replyTo: target ? { id: target.id, sender: target.sender, text: target.text.slice(0, QUOTE_MAX) } : null,
      reactions: new Map(),
      image,
    };
    room.messages.push(msg);
    room.byId.set(msg.id, msg);
    if (image) this.holdImage(msg);
    if (room.messages.length > MAX_ROOM_MESSAGES) {
      const dropped = room.messages.shift()!;
      room.byId.delete(dropped.id);
      this.dropImage(dropped);
    }

    room.sentCount.set(p, (room.sentCount.get(p) ?? 0) + 1);

    // Recorded before it's delivered: a message someone has seen is never missing from the database.
    const conversation = this.conversationState(room);
    this.record({
      type: "message",
      message: {
        id: msg.id,
        conversationId: room.id,
        seq: conversation.messageCount,
        sender: p.clientId,
        text,
        at: msg.at,
        replyTo: msg.replyTo && {
          messageId: msg.replyTo.id,
          sender: msg.replyTo.sender.clientId,
          text: msg.replyTo.text,
        },
      },
      conversation,
    });

    for (const member of room.members) {
      this.emitTo(member, "message", this.view(msg, member));
    }

    this.keep(room, msg);
    this.keepRead(p);

    if (!room.friend.eligible && !room.friend.friendId && room.members.every((m) => (room.sentCount.get(m) ?? 0) >= FRIEND_MIN_MESSAGES)) {
      room.friend.eligible = true;
      this.emitFriendState(room);
    }
    return true;
  }

  // ---------- stay in touch ----------

  /** Yes = send or accept a friend request, no = decline. Both yes = friends. */
  async friendRespond(socketId: string, yes: boolean) {
    const p = this.bySocket.get(socketId);
    if (!p) return;
    const { room } = p;
    const f = room.friend;
    const partner = this.partnerOf(p);
    if (f.friendId || this.isBlocked(p.clientId, partner.clientId)) return;
    // Same answer again. Asking once more after a "No thanks" isn't: that's a new request.
    if (yes ? f.wants.has(p) && !f.declined.has(partner) : f.declined.has(p)) return;
    if (!f.eligible) {
      // Asking before it was suggested: fine in a live chat.
      if (!yes || room.ended) return;
      f.eligible = true;
    }
    if (yes) {
      f.declined.delete(p);
      f.wants.add(p);
      f.declined.delete(partner); // an earlier "No thanks" doesn't answer this one
    } else {
      f.wants.delete(p);
      f.declined.add(p);
    }
    if (f.wants.has(p) && f.wants.has(partner)) {
      try {
        const friendId = await this.hooks.makeFriends(p.clientId, partner.clientId, room.messages.map(toShared));
        f.friendId = friendId;
        // Catch anything said or reacted to while that was saving.
        this.hooks
          .keepMessages(friendId, room.messages.map(toShared))
          .catch((err) => console.error("keepMessages failed", err));
      } catch (err) {
        console.error("makeFriends failed", err);
        f.wants.delete(p);
        this.emitTo(p, "friend_error", "Could not save friendship. Try again.");
      }
    }
    this.emitFriendState(room);
  }

  /** Two people became friends somewhere else (friend ID, story), or stopped being friends: their open chat shows it. */
  friendshipChanged(a: string, b: string, friendId: string | null) {
    for (const p of this.byToken.values()) {
      const { room } = p;
      if (p.clientId !== a || this.partnerOf(p).clientId !== b) continue;
      if (room.ended || room.friend.friendId === friendId) continue;
      if (friendId && room.members.some((m) => m.hidesFriends)) continue;
      // `eligible` shows the card: "You're friends now!"
      room.friend = { eligible: !!friendId, wants: new Set(), declined: new Set(), friendId: null };
      this.setFriends(room, friendId);
    }
  }

  private setFriends(room: Room, friendId: string | null) {
    room.friend.friendId = friendId;
    if (friendId && room.messages.length) {
      this.hooks
        .keepMessages(friendId, room.messages.map(toShared))
        .catch((err) => console.error("keepMessages failed", err));
    }
    this.emitFriendState(room);
  }

  private friendStateFor(p: Participant) {
    const f = p.room.friend;
    const partner = this.partnerOf(p);
    const state = (x: Participant) => (f.wants.has(x) ? "requested" : f.declined.has(x) ? "declined" : "none");
    return { eligible: f.eligible, me: state(p), them: state(partner), friendId: f.friendId };
  }

  private emitFriendState(room: Room) {
    for (const m of room.members) this.emitTo(m, "friend_state", this.friendStateFor(m));
  }

  typing(socketId: string, isTyping: boolean) {
    const p = this.bySocket.get(socketId);
    if (p && !p.room.ended) this.emitTo(this.partnerOf(p), "typing", isTyping);
  }

  /** The reader has seen everything up to messageId; tell the person who wrote it. */
  seen(socketId: string, messageId: string) {
    const p = this.bySocket.get(socketId);
    const msg = p?.room.byId.get(messageId);
    if (!p || !msg || msg.sender === p) return;
    p.room.seenBy.set(p, messageId);
    this.keepRead(p);
    this.emitTo(msg.sender, "seen", messageId);
  }

  /** Set, change or (same emoji again / null) remove this person's reaction on a message. */
  react(socketId: string, messageId: string, emoji: string | null) {
    const p = this.bySocket.get(socketId);
    const msg = p?.room.byId.get(messageId);
    if (!p || !msg || msg.unsent || p.room.ended) return;
    if (emoji === null || msg.reactions.get(p) === emoji) msg.reactions.delete(p);
    else if (REACTIONS.includes(emoji)) msg.reactions.set(p, emoji);
    else return;
    this.keep(p.room, msg);
    this.record({
      type: "reactions",
      messageId,
      reactions: [...msg.reactions].map(([who, e]) => ({ by: who.clientId, emoji: e })),
    });
    for (const member of p.room.members) {
      this.emitTo(member, "reaction", { messageId, reactions: this.reactionsFor(msg, member) });
    }
  }

  /** Takes back one of this person's own messages: both see only that there was one. */
  unsend(socketId: string, messageId: string): boolean {
    const p = this.bySocket.get(socketId);
    const msg = p?.room.byId.get(messageId);
    if (!p || !msg || msg.sender !== p || msg.unsent || p.room.ended) return false;
    this.blank(p.room, msg);
    const { friendId } = p.room.friend;
    if (friendId)
      this.hooks.unsendKept(friendId, messageId, p.clientId).catch((err) => console.error("unsendKept failed", err));
    return true;
  }

  /** The same message was taken back in the friend chat. */
  unsentByFriend(messageId: string, sender: string) {
    for (const { room } of this.byToken.values()) {
      const msg = room.byId.get(messageId);
      if (msg?.sender.clientId === sender) return this.blank(room, msg);
    }
  }

  /** It keeps its place in the chat, without anything that was in it. */
  private blank(room: Room, msg: RoomMessage) {
    this.dropImage(msg);
    Object.assign(msg, { unsent: true, text: UNSENT_TEXT, image: undefined, replyTo: null });
    msg.reactions.clear();
    for (const m of room.messages) if (m.replyTo?.id === msg.id) m.replyTo.text = UNSENT_TEXT;
    for (const member of room.members) this.emitTo(member, "unsent", { messageId: msg.id });
  }

  /** Transcript of this socket's current (or just-ended) chat, from its point of view. */
  transcriptFor(socketId: string) {
    const p = this.bySocket.get(socketId);
    if (!p) return null;
    return {
      roomId: p.room.id,
      messages: p.room.messages.map((m) => {
        const v = this.view(m, p);
        return {
          from: v.from,
          text: v.text,
          at: new Date(v.at),
          replyTo: v.replyTo ? { from: v.replyTo.from, text: v.replyTo.text } : undefined,
          reactions: v.reactions,
          unsent: v.unsent,
        };
      }),
    };
  }

  // ---------- helpers ----------

  private conversationState(room: Room): ConversationState {
    const { ended } = room;
    return {
      id: room.id,
      participants: room.members.map((m) => m.clientId),
      startedAt: room.startedAt,
      ended: ended && { at: ended.at, by: ended.by.clientId, reason: ended.reason },
      messageCount: room.members.reduce((n, m) => n + (room.sentCount.get(m) ?? 0), 0),
      lastMessageAt: room.messages.at(-1)?.at ?? room.startedAt,
    };
  }

  /** The chat ended or reopened. Chats where nobody said anything aren't worth keeping. */
  private recordConversation(room: Room) {
    if (room.messages.length) this.record({ type: "conversation", conversation: this.conversationState(room) });
  }

  /** Once they're friends, the rest of this chat also goes into their friend chat. */
  private keep(room: Room, msg: RoomMessage) {
    const { friendId } = room.friend;
    if (friendId)
      this.hooks.keepMessages(friendId, [toShared(msg)]).catch((err) => console.error("keepMessages failed", err));
  }

  private keepRead(p: Participant) {
    const { friendId } = p.room.friend;
    if (friendId) this.hooks.markRead(friendId, p.clientId).catch((err) => console.error("markRead failed", err));
  }

  private end(p: Participant, reason: EndReason) {
    const { room } = p;
    if (room.ended) return;
    room.ended = { by: p, reason, at: Date.now(), bothAway: room.members.every((m) => m.socketId === null) };
    for (const m of room.members) {
      if (m.graceTimer) clearTimeout(m.graceTimer);
      m.graceTimer = null;
    }
    this.recordConversation(room);
    this.emitTo(this.partnerOf(p), "partner_left", { reason });
    this.scheduleCleanup(room);
  }

  private scheduleCleanup(room: Room) {
    room.cleanup = setTimeout(() => {
      room.members.forEach((m) => this.forget(m));
      room.messages.forEach((m) => this.dropImage(m));
    }, ENDED_ROOM_TTL_MS).unref();
  }

  /** End this socket's chat (if any) and drop its seat: used when starting a new chat. */
  private release(socketId: string) {
    const p = this.bySocket.get(socketId);
    if (!p) return;
    this.end(p, "left");
    this.forget(p);
  }

  private forget(p: Participant) {
    if (p.graceTimer) clearTimeout(p.graceTimer);
    p.graceTimer = null;
    if (p.socketId && this.bySocket.get(p.socketId) === p) this.bySocket.delete(p.socketId);
    p.socketId = null;
    this.byToken.delete(p.token);
  }

  private partnerOf(p: Participant): Participant {
    return p.room.members[0] === p ? p.room.members[1] : p.room.members[0];
  }

  private emitTo(p: Participant, event: string, ...args: unknown[]) {
    if (p.socketId) this.io.to(p.socketId).emit(event, ...args);
  }

  private rel(sender: Participant, viewer: Participant): From {
    return sender === viewer ? "me" : "stranger";
  }

  private reactionsFor(m: RoomMessage, viewer: Participant) {
    const out: Partial<Record<From, string>> = {};
    for (const [who, emoji] of m.reactions) out[this.rel(who, viewer)] = emoji;
    return out;
  }

  private view(m: RoomMessage, viewer: Participant) {
    return {
      id: m.id,
      tempId: m.sender === viewer ? m.tempId : undefined,
      from: this.rel(m.sender, viewer),
      text: m.text,
      at: m.at,
      replyTo: m.replyTo ? { id: m.replyTo.id, from: this.rel(m.replyTo.sender, viewer), text: m.replyTo.text } : null,
      reactions: this.reactionsFor(m, viewer),
      // Just the size: the picture itself is fetched separately (getImage), so resuming a chat stays light.
      image: m.image ? { w: m.image.w, h: m.image.h } : undefined,
      unsent: m.unsent,
    };
  }

  private removeFromQueue(socketId: string) {
    this.waiting = this.waiting.filter((id) => id !== socketId);
  }
}
