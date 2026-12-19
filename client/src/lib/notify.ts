"use client";

import { getPrefs } from "./prefs";

/** Ask the browser for permission. Returns true if alerts can be shown. */
export async function requestAlerts(): Promise<boolean> {
  if (typeof Notification === "undefined") return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  return (await Notification.requestPermission()) === "granted";
}

/** Whether friends' messages come as push notifications (see push.ts). Then the page must not show them as well. */
let pushes = false;
export const setPushes = (on: boolean) => {
  pushes = on;
};

/** A message from a friend, while their chat is open in a tab in the background. */
export function notifyFriend(body: string) {
  if (!pushes) notify(body);
}

/** Their messages have been read: takes their notification away. */
export async function clearFriendAlert(friendId: string) {
  if (!pushes) return;
  const registration = await navigator.serviceWorker.ready;
  for (const n of await registration.getNotifications({ tag: friendId })) n.close();
}

/** iPhones and iPads (whose Safari says it's a Mac) only allow notifications for sites on the Home Screen. */
export const needsHomeScreen = () =>
  typeof Notification === "undefined" &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

/** System notification, only when alerts are on and the tab is in the background. */
export function notify(body: string) {
  if (!getPrefs().alerts || document.visibilityState === "visible") return;
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    const n = new Notification("NGC Strangers", { body, icon: "/icon.svg", tag: "ngc-chat" });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    // some mobile browsers only allow notifications from a service worker
  }
}
