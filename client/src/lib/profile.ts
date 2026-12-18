"use client";

import { useSyncExternalStore } from "react";

export type Gender = "male" | "female";
export const NAME_MAX = 20;

/** What strangers see about you. Both parts are optional; nothing is set unless you set it. */
export interface Profile {
  name: string | null;
  gender: Gender | null;
}

const KEY = "ngc_profile";
const EMPTY: Profile = { name: null, gender: null };
const listeners = new Set<(p: Profile) => void>();
let cache: Profile | null = null;

export function getProfile(): Profile {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    cache = {
      name: typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, NAME_MAX) : null,
      gender: raw?.gender === "male" || raw?.gender === "female" ? raw.gender : null,
    };
  } catch {
    cache = EMPTY;
  }
  return cache;
}

export function setProfile(profile: Profile) {
  const name = profile.name?.replace(/\s+/g, " ").trim().slice(0, NAME_MAX) || null;
  cache = { name, gender: profile.gender };
  if (!name && !cache.gender) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, JSON.stringify(cache));
  listeners.forEach((l) => l(cache!));
}

/** Runs whenever the profile changes (here, not in other tabs). Returns the unsubscribe. */
export function onProfileChange(listener: (p: Profile) => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useProfile(): Profile {
  return useSyncExternalStore(onProfileChange, getProfile, () => EMPTY);
}

export const genderLabel = (g: Gender | null) => (g === "male" ? "Male" : g === "female" ? "Female" : null);
