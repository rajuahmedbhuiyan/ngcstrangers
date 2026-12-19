"use client";

import { useSyncExternalStore } from "react";

export type Gender = "male" | "female";
export const NAME_MAX = 20;

/** What strangers and friends see about someone. Every part is optional; nothing is set unless you set it. */
export interface Profile {
  name: string | null;
  gender: Gender | null;
  /** Address of the photo (older servers don't send it). */
  photo?: string | null;
}

/** My own, as kept in this browser. */
export interface MyProfile extends Profile {
  photo: string | null;
  /** Off: nobody else sees any of it. */
  visible: boolean;
}

const KEY = "ngc_profile";
const EMPTY: MyProfile = { name: null, gender: null, photo: null, visible: true };
const listeners = new Set<() => void>();
let cache: MyProfile | null = null;

export function getProfile(): MyProfile {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    cache = {
      name: typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, NAME_MAX) : null,
      gender: raw?.gender === "male" || raw?.gender === "female" ? raw.gender : null,
      photo: typeof raw?.photo === "string" ? raw.photo : null,
      visible: raw?.visible !== false,
    };
  } catch {
    cache = EMPTY;
  }
  return cache;
}

export function setProfile(profile: MyProfile) {
  const name = profile.name?.replace(/\s+/g, " ").trim().slice(0, NAME_MAX) || null;
  cache = { ...profile, name };
  if (!name && !cache.gender && !cache.photo && cache.visible) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, JSON.stringify(cache));
  listeners.forEach((l) => l());
}

/** What goes to the server, and from there to strangers and friends: nothing at all while hidden. */
export function publicProfile(): Profile {
  const { name, gender, photo, visible } = getProfile();
  return visible ? { name, gender, photo } : { name: null, gender: null, photo: null };
}

// Changed or hidden in another tab: without this, this tab would keep sending the old one.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY && e.key !== null) return;
    cache = null;
    listeners.forEach((l) => l());
  });
}

/** Runs whenever the profile changes, also in another tab. Returns the unsubscribe. */
export function onProfileChange(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useProfile(): MyProfile {
  return useSyncExternalStore(onProfileChange, getProfile, () => EMPTY);
}

export const genderLabel = (g: Gender | null) => (g === "male" ? "Male" : g === "female" ? "Female" : null);
