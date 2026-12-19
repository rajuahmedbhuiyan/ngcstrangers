"use client";

import { useSyncExternalStore } from "react";

export interface Prefs {
  sound: boolean;
  theme: "dark" | "light";
  alerts: boolean;
  /** Let abusive words through (only works when the other person allows them too). */
  filterOff: boolean;
  /** The row of stories on the home page. */
  stories: boolean;
  /** Strangers in that row, not only friends. */
  strangerStories: boolean;
  /** Say so when a stranger chat is with a friend (only works when the friend has it on too). */
  showFriends: boolean;
}

const KEYS: Record<keyof Prefs, string> = {
  sound: "ngc_sound",
  theme: "ngc_theme",
  alerts: "ngc_alerts",
  filterOff: "ngc_filter_off",
  stories: "ngc_stories",
  strangerStories: "ngc_stranger_stories",
  showFriends: "ngc_show_friends",
};
const SERVER_PREFS: Prefs = {
  sound: false,
  theme: "dark",
  alerts: false,
  filterOff: false,
  stories: true,
  strangerStories: true,
  showFriends: true,
};
const listeners = new Set<() => void>();
let cache: Prefs | null = null;

export function getPrefs(): Prefs {
  if (cache) return cache;
  const canNotify = typeof Notification !== "undefined" && Notification.permission === "granted";
  cache = {
    sound: localStorage.getItem(KEYS.sound) === "on", // off until turned on in the menu
    theme: localStorage.getItem(KEYS.theme) === "light" ? "light" : "dark",
    alerts: localStorage.getItem(KEYS.alerts) === "on" && canNotify,
    filterOff: localStorage.getItem(KEYS.filterOff) === "on",
    stories: localStorage.getItem(KEYS.stories) !== "off",
    strangerStories: localStorage.getItem(KEYS.strangerStories) !== "off",
    showFriends: localStorage.getItem(KEYS.showFriends) !== "off",
  };
  return cache;
}

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  const stored = typeof value === "boolean" ? (value ? "on" : "off") : String(value);
  localStorage.setItem(KEYS[key], stored);
  cache = { ...getPrefs(), [key]: value };
  if (key === "stories") document.documentElement.classList.toggle("no-stories", !value);
  if (key === "theme") {
    const root = document.documentElement;
    root.classList.add("theme-switch");
    root.classList.toggle("light", value === "light");
    setTimeout(() => root.classList.remove("theme-switch"), 60);
  }
  listeners.forEach((l) => l());
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getPrefs,
    () => SERVER_PREFS,
  );
}
