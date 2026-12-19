"use client";

import { useEffect, useSyncExternalStore } from "react";
import { getClientId } from "./clientId";
import { SERVER_URL } from "./config";
import type { Profile } from "./profile";
import { getSocket } from "./socket";

/** With the profile they show, if any (older servers don't send it). */
export interface FriendSummary extends Partial<Profile> {
  id: string;
  since: string;
  online: boolean;
  unread: number;
  lastMessage: { from: "me" | "friend"; text: string; at: string } | null;
}

export interface FriendMessage {
  id: string;
  from: "me" | "friend";
  text: string;
  at: string;
  replyTo?: {
    id?: string;
    from: "me" | "friend";
    text: string;
    /** When it answers a story. The little picture is there while the story is up. */
    story?: { id: string; thumb: string | null };
  };
  reactions?: { me?: string; friend?: string };
  image?: { w: number; h: number };
  /** Taken back by who sent it. */
  unsent?: boolean;
}

export interface FriendDetail extends Partial<Profile> {
  id: string;
  since: string;
  online: boolean;
  theirLastRead: string | null;
  messages: FriendMessage[];
}

/** Someone who wants to be friends. Shows what they let strangers see. */
export interface FriendRequest {
  id: string;
  name: string | null;
  gender: "male" | "female" | null;
  photo: string | null;
  /** Where they found me: my story, or my friend ID. */
  via: "story" | "code";
  at: string;
}

export const NOT_FOUND = "Friend not found";

async function request<T>(path: string, init?: RequestInit, clientId?: string): Promise<T> {
  const res = await fetch(`${SERVER_URL}${path}`, {
    ...init,
    headers: { "x-client-id": clientId ?? getClientId(), ...init?.headers },
  });
  if (!res.ok) throw new Error(res.status === 404 ? NOT_FOUND : `Request failed (${res.status})`);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const listFriends = () => request<FriendSummary[]>("/api/friends");
export const answerRequest = (id: string, answer: "accept" | "decline") =>
  request<{ friendId: string | null }>(`/api/friends/requests/${encodeURIComponent(id)}/${answer}`, { method: "POST" });
/** My friend ID: short, to give to others. Not secret, unlike the backup code. */
export const getMyCode = () => request<{ code: string }>("/api/friends/code").then((r) => r.code);
/** Asks the person with this friend ID to be friends. If they had already asked me, we're friends right away. */
export async function addByCode(code: string): Promise<{ friendId: string | null }> {
  const res = await fetch(`${SERVER_URL}/api/friends/add`, {
    method: "POST",
    headers: { "x-client-id": getClientId(), "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  const answer = await res.json();
  if (!res.ok) throw new Error(answer.error);
  return answer;
}

// ---------- friend chats, kept in memory so they open at once ----------

const chats = new Map<string, FriendDetail>();
const onTheirWay = new Map<string, Promise<FriendDetail | null>>();

export async function getFriend(id: string): Promise<FriendDetail> {
  const chat = await request<FriendDetail>(`/api/friends/${encodeURIComponent(id)}`);
  chats.set(id, chat);
  return chat;
}
/** The chat as it was loaded last. Show it, then ask for it again: there may be something new. */
export const knownChat = (id: string) => chats.get(id);
/** The chat that `loadAhead` is still loading. Null if that failed. */
export const chatOnItsWay = (id: string) => onTheirWay.get(id);
export const forgetChat = (id: string) => chats.delete(id);
/** Loads a chat before it's opened, unless the newest one is here already. */
export function loadAhead({ id, lastMessage }: FriendSummary) {
  const known = chats.get(id);
  if (onTheirWay.has(id) || (known && known.messages.at(-1)?.at === lastMessage?.at)) return;
  const chat = getFriend(id)
    .catch(() => null) // opening it asks again
    .finally(() => onTheirWay.delete(id));
  onTheirWay.set(id, chat);
}

/** A photo from a friend chat (stored on the server with the chat). */
export async function getFriendPhoto(friendId: string, messageId: string): Promise<Blob | null> {
  const load = async (cache: RequestCache) => {
    const res = await fetch(
      `${SERVER_URL}/api/friends/${encodeURIComponent(friendId)}/messages/${encodeURIComponent(messageId)}/image`,
      { headers: { "x-client-id": getClientId() }, cache },
    );
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return res.blob();
  };
  const photo = await load("default");
  if (!photo || photo.size) return photo;
  // The server once sent photos empty, and browsers kept those copies for a year: ask again, past the saved copy.
  const fresh = await load("reload");
  return fresh?.size ? fresh : null;
}
export const removeFriend = (id: string) => request<void>(`/api/friends/${encodeURIComponent(id)}`, { method: "DELETE" });
/** Keeps a copy in my saved chats, which stays when the friendship ends. Answers its id there. */
export const saveFriendChat = (id: string) =>
  request<{ id: string }>(`/api/friends/${encodeURIComponent(id)}/save`, { method: "POST" }).then((r) => r.id);
/** Both also end the friendship. They aren't told why. */
export const blockFriend = (id: string) =>
  request<void>(`/api/friends/${encodeURIComponent(id)}/block`, { method: "POST" });
export const reportFriend = (id: string, reason: string, details: string) =>
  request<void>(`/api/friends/${encodeURIComponent(id)}/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason, details }),
  });
export const identitySummary = (clientId: string) =>
  request<{ friends: number; savedChats: number }>("/api/me", undefined, clientId);

/** A friend changed, showed or hid their profile. */
export type FriendProfile = { friendId: string } & Profile;

interface FriendList {
  /** Null until it's loaded for the first time in this browser. */
  friends: FriendSummary[] | null;
  requests: FriendRequest[];
  error: boolean;
}

// The list as it was last, also after a reload: it's there at once, and brought up to date without anyone noticing.
const LIST_KEY = "ngc_friends";
const NO_LIST: FriendList = { friends: null, requests: [], error: false };
const listListeners = new Set<() => void>();
let list: FriendList | null = null;

function readList(): FriendList {
  if (list) return list;
  list = NO_LIST;
  try {
    const saved = JSON.parse(localStorage.getItem(LIST_KEY) ?? "null");
    // Another person's list, after switching with a backup code, doesn't count.
    if (saved?.owner === getClientId() && Array.isArray(saved.friends) && Array.isArray(saved.requests)) {
      // Who's online is only known once the server says so.
      const friends = (saved.friends as FriendSummary[]).map((f) => ({ ...f, online: false }));
      list = { friends, requests: saved.requests, error: false };
    }
  } catch {}
  return list;
}

function changeList(change: Partial<FriendList>) {
  list = { ...readList(), ...change };
  const { friends, requests } = list;
  try {
    if (friends) localStorage.setItem(LIST_KEY, JSON.stringify({ owner: getClientId(), friends, requests }));
  } catch {} // full or blocked: it's still in memory
  listListeners.forEach((l) => l());
}

const changeFriend = (id: string, change: Partial<FriendSummary>) => {
  const { friends } = readList();
  if (friends?.some((f) => f.id === id)) {
    changeList({ friends: friends.map((f) => (f.id === id ? { ...f, ...change } : f)) });
  }
};

/** Their messages were read here: the list doesn't have to wait for the server to know. */
export const friendRead = (id: string) => {
  if (readList().friends?.some((f) => f.id === id && f.unread)) changeFriend(id, { unread: 0 });
};

/** Not friends anymore: nothing of them stays in memory or in the list. */
export function forgetFriend(id: string) {
  forgetChat(id);
  const { friends } = readList();
  if (friends?.some((f) => f.id === id)) changeList({ friends: friends.filter((f) => f.id !== id) });
}

let lastAsked = 0;
/** Gets the list again. What's there stays on screen meanwhile. */
function refreshList() {
  const asked = ++lastAsked;
  listFriends()
    .then((friends) => asked === lastAsked && changeList({ friends, error: false }))
    .catch(() => asked === lastAsked && changeList({ error: true }));
  request<FriendRequest[]>("/api/friends/requests")
    .then((requests) => asked === lastAsked && changeList({ requests }))
    .catch(() => {}); // keeps the ones it has
}

/** Keeps the list up to date while something shows it. Returns the way to stop. */
function watchList() {
  const s = getSocket();
  const onPresence = ({ friendId, online }: { friendId: string; online: boolean }) => changeFriend(friendId, { online });
  const onProfile = ({ friendId, ...profile }: FriendProfile) => changeFriend(friendId, profile);
  const onNamed = ({ friendId, name }: { friendId: string; name: string }) => nameFriendIfUnnamed(friendId, name);
  /** Also out of the copy loaded ahead. */
  const onUnsent = ({ friendId }: { friendId: string }) => {
    forgetChat(friendId);
    refreshList();
  };
  s.on("dm_unsent", onUnsent);
  s.on("friend_named", onNamed);
  s.on("friends_changed", refreshList);
  s.on("dm", refreshList);
  s.on("connect", refreshList);
  s.on("friend_presence", onPresence);
  s.on("friend_profile", onProfile);
  return () => {
    s.off("dm_unsent", onUnsent);
    s.off("friend_named", onNamed);
    s.off("friends_changed", refreshList);
    s.off("dm", refreshList);
    s.off("connect", refreshList);
    s.off("friend_presence", onPresence);
    s.off("friend_profile", onProfile);
  };
}

const subscribeList = (l: () => void) => {
  listListeners.add(l);
  return () => void listListeners.delete(l);
};

/** How many places show the list now: they share it, so the server is only asked once. */
let shownIn = 0;
let stopWatching = () => {};

/** Live friend list: refreshes on new friends, messages and presence changes. */
export function useFriends() {
  useEffect(() => {
    refreshList();
    if (!shownIn++) stopWatching = watchList();
    return () => {
      if (!--shownIn) stopWatching();
    };
  }, []);
  return { ...useSyncExternalStore(subscribeList, readList, () => NO_LIST), refresh: refreshList };
}

/** What the list last said about a friend, for the top of their chat while it's still loading. */
export const useKnownFriend = (id: string): FriendSummary | undefined =>
  useSyncExternalStore(subscribeList, readList, () => NO_LIST).friends?.find((f) => f.id === id);

export const totalUnread = (friends: FriendSummary[] | null) => friends?.reduce((n, f) => n + f.unread, 0) ?? 0;

// ---------- names you give friends (this device only) ----------

const NAMES_KEY = "ngc_friend_names";
const nameListeners = new Set<() => void>();
let namesCache: Record<string, string> | null = null;
const EMPTY: Record<string, string> = {};

export function readNames(): Record<string, string> {
  if (namesCache) return namesCache;
  try {
    namesCache = JSON.parse(localStorage.getItem(NAMES_KEY) ?? "{}");
  } catch {
    namesCache = {};
  }
  return namesCache!;
}

export function setFriendName(id: string, name: string) {
  const next = { ...readNames() };
  if (name.trim()) next[id] = name.trim().slice(0, 40);
  else delete next[id];
  localStorage.setItem(NAMES_KEY, JSON.stringify(next));
  namesCache = next;
  nameListeners.forEach((l) => l());
}

/** A new friend starts with the name they showed in the stranger chat, unless you already named them. */
export function nameFriendIfUnnamed(id: string, name: string) {
  if (!readNames()[id]) setFriendName(id, name);
}

export function useFriendNames(): Record<string, string> {
  return useSyncExternalStore(
    (l) => {
      nameListeners.add(l);
      return () => nameListeners.delete(l);
    },
    readNames,
    () => EMPTY,
  );
}

// ---------- muted friends (this device only) ----------

const MUTED_KEY = "ngc_muted_friends";
const mutedListeners = new Set<() => void>();
let mutedCache: string[] | null = null;

function readMuted(): string[] {
  if (mutedCache) return mutedCache;
  try {
    mutedCache = JSON.parse(localStorage.getItem(MUTED_KEY) ?? "[]");
  } catch {
    mutedCache = [];
  }
  return mutedCache!;
}

export const isFriendMuted = (id: string) => readMuted().includes(id);
export const mutedFriends = () => readMuted();

/** No sound or alert for this friend's messages. They still come in and count as unread. */
export function setFriendMuted(id: string, muted: boolean) {
  const others = readMuted().filter((x) => x !== id);
  mutedCache = muted ? [...others, id] : others;
  localStorage.setItem(MUTED_KEY, JSON.stringify(mutedCache));
  mutedListeners.forEach((l) => l());
}

export function useFriendMuted(id: string): boolean {
  return useSyncExternalStore(
    (l) => {
      mutedListeners.add(l);
      return () => mutedListeners.delete(l);
    },
    () => isFriendMuted(id),
    () => false,
  );
}

/** Calls back when a friend is named, muted or unmuted. */
export function onFriendPrefs(listener: () => void) {
  nameListeners.add(listener);
  mutedListeners.add(listener);
}

export function defaultFriendName(since: string) {
  return `Friend from ${new Date(since).toLocaleDateString([], { month: "short", day: "numeric" })}`;
}

/** The name you gave them, or else the one they show. */
export const friendName = (given: string | undefined, f: { since: string; name?: string | null }) =>
  given || f.name || defaultFriendName(f.since);

export function friendHue(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}
