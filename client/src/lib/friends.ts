"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { getClientId } from "./clientId";
import { SERVER_URL } from "./config";
import { getSocket } from "./socket";

export interface FriendSummary {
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
}

export interface FriendDetail {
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

async function request<T>(path: string, init?: RequestInit, clientId?: string): Promise<T> {
  const res = await fetch(`${SERVER_URL}${path}`, {
    ...init,
    headers: { "x-client-id": clientId ?? getClientId(), ...init?.headers },
  });
  if (!res.ok) throw new Error(res.status === 404 ? "Friend not found" : `Request failed (${res.status})`);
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
export const getFriend = (id: string) => request<FriendDetail>(`/api/friends/${encodeURIComponent(id)}`);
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
export const identitySummary = (clientId: string) =>
  request<{ friends: number; savedChats: number }>("/api/me", undefined, clientId);

/** Live friend list: refreshes on new friends, messages and presence changes. */
export function useFriends() {
  const [friends, setFriends] = useState<FriendSummary[] | null>(null);
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [error, setError] = useState(false);

  const refresh = useCallback(() => {
    listFriends()
      .then((f) => {
        setFriends(f);
        setError(false);
      })
      .catch(() => setError(true));
    request<FriendRequest[]>("/api/friends/requests")
      .then(setRequests)
      .catch(() => {}); // keeps the ones it has
  }, []);

  useEffect(() => {
    refresh();
    const s = getSocket();
    const onPresence = ({ friendId, online }: { friendId: string; online: boolean }) =>
      setFriends((prev) => prev?.map((f) => (f.id === friendId ? { ...f, online } : f)) ?? prev);
    const onNamed = ({ friendId, name }: { friendId: string; name: string }) => nameFriendIfUnnamed(friendId, name);
    s.on("friend_named", onNamed);
    s.on("friends_changed", refresh);
    s.on("dm", refresh);
    s.on("connect", refresh);
    s.on("friend_presence", onPresence);
    return () => {
      s.off("friend_named", onNamed);
      s.off("friends_changed", refresh);
      s.off("dm", refresh);
      s.off("connect", refresh);
      s.off("friend_presence", onPresence);
    };
  }, [refresh]);

  return { friends, requests, error, refresh };
}

export const totalUnread = (friends: FriendSummary[] | null) => friends?.reduce((n, f) => n + f.unread, 0) ?? 0;

// ---------- names you give friends (this device only) ----------

const NAMES_KEY = "ngc_friend_names";
const nameListeners = new Set<() => void>();
let namesCache: Record<string, string> | null = null;
const EMPTY: Record<string, string> = {};

function readNames(): Record<string, string> {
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

export function defaultFriendName(since: string) {
  return `Friend from ${new Date(since).toLocaleDateString([], { month: "short", day: "numeric" })}`;
}

export function friendHue(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}
