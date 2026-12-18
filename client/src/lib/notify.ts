"use client";

import { getPrefs } from "./prefs";

/** Ask the browser for permission. Returns true if alerts can be shown. */
export async function requestAlerts(): Promise<boolean> {
  if (typeof Notification === "undefined") return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  return (await Notification.requestPermission()) === "granted";
}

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
