import express from "express";
import type { Server, Socket } from "socket.io";
import { getVapidHeaders, sendNotification } from "web-push";
import { ownerFrom } from "./auth.js";
import { PushDevice } from "./models/PushDevice.js";

/** Browsers one person can get notifications in. The ones seen longest ago make room. */
const DEVICES_MAX = 10;
const MUTED_MAX = 1000;
const TEXT_MAX = 200;
/** How long a message waits for a device that's off. */
const WAIT_SECONDS = 3 * 24 * 60 * 60;
/** The push services of Chrome and Edge, Firefox, Safari and Windows. We never send anything to another address. */
const SERVICES = ["fcm.googleapis.com", "jmt17.google.com", ".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"];

export function isPushService(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 1000 || !URL.canParse(endpoint)) return false;
  const { protocol, hostname, port } = new URL(endpoint);
  return protocol === "https:" && !port && SERVICES.some((s) => (s.startsWith(".") ? hostname.endsWith(s) : hostname === s));
}

const isKey = (key: unknown, bytes: number): key is string =>
  typeof key === "string" && key.length < 200 && Buffer.from(key, "base64url").length === bytes;

const { VAPID_PUBLIC_KEY: publicKey = "", VAPID_PRIVATE_KEY: privateKey = "" } = process.env;
const vapidDetails = { subject: "https://ngcstrangers.vercel.app", publicKey, privateKey };
const ready = (() => {
  if (!publicKey || !privateKey) return false;
  try {
    getVapidHeaders("https://fcm.googleapis.com", vapidDetails.subject, publicKey, privateKey, "aes128gcm"); // throws if they're wrong
    return true;
  } catch (err) {
    console.error("Notifications are off, the VAPID keys are wrong:", (err as Error).message);
    return false;
  }
})();

export interface FriendNote {
  friendId: string;
  /** For the name a friend without one gets. The names people give are only in their browser, which adds them itself. */
  since: Date;
  /** What they call themselves, if they show it. */
  name?: string | null;
  text: string;
}

export function createPush(io: Server, roomOf: (clientId: string) => string) {
  /** Is using the site somewhere, so sees messages without a notification. */
  function isLooking(clientId: string) {
    for (const id of io.sockets.adapter.rooms.get(roomOf(clientId)) ?? []) {
      if (io.sockets.sockets.get(id)?.data.hidden === false) return true;
    }
    return false;
  }

  /** Tells a friend about a message if they aren't here to see it. Never throws, and nobody waits for it. */
  async function notify(to: string, { friendId, since, name, text }: FriendNote): Promise<void> {
    if (!ready || isLooking(to)) return;
    try {
      const devices = await PushDevice.find({ owner: to, muted: { $ne: friendId } }).lean();
      const payload = JSON.stringify({ friendId, since, name, text: text.slice(0, TEXT_MAX) });
      await Promise.all(
        devices.map(async ({ _id, endpoint, keys }) => {
          try {
            await sendNotification({ endpoint, keys: { p256dh: keys.p256dh!, auth: keys.auth! } }, payload, {
              vapidDetails,
              TTL: WAIT_SECONDS,
              urgency: "high",
              topic: friendId, // a device that was off only gets the newest one of each friend
              timeout: 10_000,
            });
          } catch (err) {
            const status = (err as { statusCode?: number }).statusCode;
            // Gone: notifications were turned off there, or the browser was removed.
            if (status === 404 || status === 410) await PushDevice.deleteOne({ _id });
            else console.error("notification failed", status ?? (err as Error).message);
          }
        }),
      );
    } catch (err) {
      console.error("notifications failed", err);
    }
  }

  const router = express.Router();

  router.get("/key", (_req, res) => {
    if (!ready) return void res.status(404).json({ error: "off" });
    res.json({ key: publicKey });
  });

  /** This browser wants notifications. Sent again when something changes: whose browser it is, or who's muted. */
  router.post("/", async (req, res) => {
    const owner = ownerFrom(req);
    const { endpoint, keys, muted } = (req.body ?? {}) as Record<string, unknown>;
    const { p256dh, auth } = (keys ?? {}) as Record<string, unknown>;
    if (!owner || !isPushService(endpoint) || !isKey(p256dh, 65) || !isKey(auth, 16)) {
      return void res.status(400).json({ error: "bad_request" });
    }
    const quiet = Array.isArray(muted) ? muted.filter((m) => typeof m === "string" && /^[0-9a-f]{24}$/.test(m)) : [];
    await PushDevice.updateOne(
      { endpoint },
      { $set: { owner, keys: { p256dh, auth }, muted: quiet.slice(0, MUTED_MAX), at: new Date() } },
      { upsert: true },
    );
    const extra = await PushDevice.find({ owner }, { _id: 1 }).sort({ at: -1 }).skip(DEVICES_MAX).lean();
    if (extra.length) await PushDevice.deleteMany({ _id: { $in: extra.map((d) => d._id) } });
    res.status(204).end();
  });

  router.delete("/", async (req, res) => {
    const owner = ownerFrom(req);
    const { endpoint } = (req.body ?? {}) as Record<string, unknown>;
    if (!owner || typeof endpoint !== "string") return void res.status(400).json({ error: "bad_request" });
    await PushDevice.deleteOne({ owner, endpoint });
    res.status(204).end();
  });

  /** Each tab says whether someone's using it. Older versions of the site don't: they count as used. */
  function attach(socket: Socket) {
    socket.data.hidden = socket.handshake.auth?.hidden === true;
    socket.on("hidden", (hidden: unknown) => {
      socket.data.hidden = hidden === true;
    });
  }

  return { router, attach, notify };
}
