"use client";

import { getClientId } from "./clientId";
import { SERVER_URL } from "./config";
import { mutedFriends, onFriendPrefs, readNames } from "./friends";
import { setPushes } from "./notify";
import { getPrefs } from "./prefs";

/**
 * Friends' messages as notifications while the site is closed. Goes with the "Message alerts" switch.
 * Load this file only when that's on: everyone else doesn't need it.
 */

/** What the server knows about this browser, so it's only told again when that changes. */
const TOLD_KEY = "ngc_push";
/** Also told again every week, in case the server lost it. */
const WEEK = 7 * 24 * 60 * 60_000;

const canPush = () => "serviceWorker" in navigator && "PushManager" in window;

const tell = (method: "POST" | "DELETE", body: string) =>
  fetch(`${SERVER_URL}/api/push`, {
    method,
    body,
    headers: { "x-client-id": getClientId(), "Content-Type": "application/json" },
  });

/** One at a time, so quickly switching on and off ends up right. */
let last: Promise<unknown> = Promise.resolve();
function inTurn(job: () => Promise<boolean>): Promise<boolean> {
  const next = last.then(job).catch(() => false);
  last = next;
  return next;
}

/** Tells the server about this browser, if there's something new. */
async function sync(): Promise<boolean> {
  if (!getPrefs().alerts || !canPush()) return false;
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  // The names stay in this browser: the service worker can't read localStorage, but it can read this.
  await (await caches.open("ngc-push")).put("/friend-names", new Response(JSON.stringify(readNames())));
  let subscription = await pushManager.getSubscription();
  if (!subscription) {
    const res = await fetch(`${SERVER_URL}/api/push/key`);
    if (!res.ok) return false; // the server has no keys for it
    const { key } = await res.json();
    subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  }
  const { endpoint, keys } = subscription.toJSON();
  const body = JSON.stringify({ endpoint, keys, muted: mutedFriends() });
  const told = `${getClientId()} ${Math.floor(Date.now() / WEEK)} ${body}`;
  if (localStorage.getItem(TOLD_KEY) !== told) {
    const res = await tell("POST", body);
    if (!res.ok) return false;
    localStorage.setItem(TOLD_KEY, told);
  }
  setPushes(true);
  return true;
}

let watching = false;

/** True if this browser now gets notifications while the site is closed. */
export function startPush(): Promise<boolean> {
  if (!watching) {
    watching = true;
    onFriendPrefs(() => void inTurn(sync));
  }
  return inTurn(sync);
}

export function stopPush(): Promise<boolean> {
  return inTurn(async () => {
    setPushes(false);
    localStorage.removeItem(TOLD_KEY);
    if (!canPush()) return false;
    const subscription = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
    if (!subscription) return false;
    await subscription.unsubscribe(); // works without the server too: it finds out with the next message
    await tell("DELETE", JSON.stringify({ endpoint: subscription.endpoint }));
    return false;
  });
}
