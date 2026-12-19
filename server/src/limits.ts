import type { IncomingMessage } from "node:http";
import { isIPv6 } from "node:net";
import type { NextFunction, Request, Response } from "express";
import type { Server, Socket } from "socket.io";
import { ownerFrom } from "./auth.js";

/**
 * What one person, and one internet address, can do. Browser ids are free to make up, so limits per person stop
 * accidents and simple spam; limits per address stop someone with many ids. A whole campus or phone network can share
 * one address, so those are high. Floods of the network itself are stopped by Cloudflare, in front of Render.
 */

/** At most `max` in each stretch of `windowMs`, for each key. No key: not limited. */
export function limitPer(max: number, windowMs: number) {
  const counts = new Map<string, number>();
  setInterval(() => counts.clear(), windowMs).unref();
  return (key: string | null) => {
    if (key === null) return true;
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count <= max;
  };
}

/**
 * Where a request comes from. On Render everything passes through Cloudflare, which writes the visitor's address itself
 * (X-Forwarded-For can be faked). Null if it's missing: without it everybody would look like the same visitor.
 */
export function addressOf(req: IncomingMessage, onRender = !!process.env.RENDER): string | null {
  const header = req.headers["cf-connecting-ip"];
  const ip = onRender ? (typeof header === "string" ? header.trim() : "") : (req.socket?.remoteAddress ?? "");
  if (!ip) return null;
  if (!isIPv6(ip) || ip.startsWith("::ffff:")) return ip;
  // One connection gets a whole /64 of IPv6 addresses: that's the first four groups.
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...start, ...Array(8 - start.length - end.length).fill("0"), ...end] : start;
  return groups.slice(0, 4).join(":");
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

// ---------- web requests ----------

const asksPerPerson = limitPer(1200, MINUTE);
const asksPerAddress = limitPer(4000, MINUTE);
const changesPerAddress = limitPer(400, MINUTE);

export function limitRequests(req: Request, res: Response, next: NextFunction) {
  const address = addressOf(req);
  const changes = req.method !== "GET" && req.method !== "HEAD";
  if (asksPerAddress(address) && (!changes || changesPerAddress(address)) && asksPerPerson(ownerFrom(req))) return next();
  res.set("Retry-After", "60").status(429).json({ error: "slow_down" });
}

// ---------- live connections ----------

const TABS_MAX = 20;
const CONNECTIONS_MAX = 400;
const connectsPerAddress = limitPer(1200, MINUTE);
const connections = new Map<string, number>();

/** Before a connection is made. The app tries again by itself when it's refused. */
export function admitConnection(req: IncomingMessage, answer: (err: string | null, ok: boolean) => void) {
  const address = addressOf(req);
  answer(null, connectsPerAddress(address) && (address === null || (connections.get(address) ?? 0) < CONNECTIONS_MAX));
}

export function countConnections(io: Server) {
  io.engine.on("connection", (connection: { request: IncomingMessage; on: (e: "close", fn: () => void) => void }) => {
    const address = addressOf(connection.request);
    if (address === null) return;
    connections.set(address, (connections.get(address) ?? 0) + 1);
    connection.on("close", () => {
      const left = (connections.get(address) ?? 1) - 1;
      if (left > 0) connections.set(address, left);
      else connections.delete(address);
    });
  });
}

export const tooManyTabs = (io: Server, room: string) => (io.sockets.adapter.rooms.get(room)?.size ?? 0) >= TABS_MAX;

// ---------- live events ----------

const eventsPerPerson = limitPer(400, 10_000);
const eventsPerAddress = limitPer(6000, 10_000);
/** Each person, all their tabs together. Far more than anyone needs by hand. Others only have the limits above. */
const EVENTS: Record<string, ReturnType<typeof limitPer>> = {
  find: limitPer(30, 10_000),
  typing: limitPer(60, 10_000),
  dm_typing: limitPer(60, 10_000),
  dm_read: limitPer(60, 10_000),
  react: limitPer(60, 10_000),
  resume: limitPer(40, 10_000),
  reconnect_chat: limitPer(20, 10_000),
  save: limitPer(20, MINUTE),
  report: limitPer(10, MINUTE),
  block: limitPer(20, MINUTE),
  profile: limitPer(30, MINUTE),
  remove_photo: limitPer(20, 10 * MINUTE),
};
/** Messages and photos are kept in the database, which isn't endless. */
const MESSAGES = new Set(["message", "image", "dm_send", "dm_image"]);
const messagesPerPerson = limitPer(5000, DAY);
const messagesPerAddress = limitPer(60_000, DAY);

/** Says no the way each event's sender expects it, so nobody is left waiting. */
function refuse(socket: Socket, event: string, args: unknown[]) {
  if (MESSAGES.has(event)) {
    const { friendId, tempId } = (args[0] ?? {}) as Record<string, unknown>;
    const id = typeof tempId === "string" ? tempId.slice(0, 64) : "";
    return void socket.emit(event.startsWith("dm_") ? "dm_failed" : "message_failed", {
      ...(typeof friendId === "string" ? { friendId: friendId.slice(0, 64) } : {}),
      tempId: id,
      reason: "rate_limited",
    });
  }
  const answer = args.at(-1);
  if (typeof answer !== "function") return;
  if (["save", "report", "block", "reconnect_chat"].includes(event)) {
    answer({ ok: false, error: "Too many tries. Wait a minute." });
  } else if (event === "set_photo") answer({ error: "rate_limited" });
  else answer(null);
}

export function limitEvents(socket: Socket) {
  const me = socket.data.clientId as string;
  const address = addressOf(socket.request);
  socket.use(([event, ...args], next) => {
    const ok =
      eventsPerPerson(me) &&
      eventsPerAddress(address) &&
      (!Object.hasOwn(EVENTS, event) || EVENTS[event](me)) &&
      (!MESSAGES.has(event) || (messagesPerPerson(me) && messagesPerAddress(address)));
    if (ok) next();
    else refuse(socket, event, args);
  });
}
