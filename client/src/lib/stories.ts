"use client";

import { useEffect, useSyncExternalStore } from "react";
import { getClientId } from "./clientId";
import { SERVER_URL } from "./config";
import { shrinkImage } from "./image";
import { nameFriendIfUnnamed } from "./friends";
import { getPrefs, setPref } from "./prefs";
import { getSocket } from "./socket";
import { type Clip, VideoError, shrinkVideo } from "./video";

export type Audience = "friends" | "everyone" | "me";

export interface Story {
  id: string;
  kind: "image" | "video";
  url: string;
  thumb: string | null;
  w: number;
  h: number;
  duration: number | null;
  at: string;
  /** Only on my own. */
  audience?: Audience;
  /** Only on my own: how often each emoji was chosen. */
  reactions?: Record<string, number>;
  /** Only on my own: how many people opened it. */
  views?: number;
  /** Only on others': the one I chose. */
  myReaction?: string | null;
}

export interface StoryPerson {
  id: string;
  /** Set when they're a friend. */
  friend: { friendId: string; since: string } | null;
  /** I sent them a friend request. */
  asked: boolean;
  name: string | null;
  gender: "male" | "female" | null;
  photo: string | null;
  stories: Story[];
}

export interface Stories {
  /** False when the server has nowhere to keep them. */
  ready: boolean;
  mine: Story[];
  friends: StoryPerson[];
  /** Everyone else, in a random order. Only some: `loadMoreStories` gets the next ones. */
  strangers: StoryPerson[];
  /** Where the next ones start, or null when that was everybody. */
  next: string | null;
  /** How many people's stories I chose not to see. */
  hidden: number;
}

/** The person id used for my own stories. */
export const ME = "me";
/** Me, with my own stories, for the viewer. */
export const myself = (stories: Story[]): StoryPerson => ({
  id: ME,
  friend: null,
  asked: false,
  name: null,
  gender: null,
  photo: null,
  stories,
});

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${SERVER_URL}/api/stories${path}`, {
    ...init,
    headers: {
      "x-client-id": getClientId(),
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** A tiny store: the same data for the row of stories, the viewer and the upload ring. */
function store<T>(
  initial: T,
  /** What this browser kept from last time, asked for once, when it's first needed. */
  load?: () => T,
) {
  let value = initial;
  let loaded = !load;
  const get = () => {
    if (!loaded && typeof window !== "undefined") {
      loaded = true;
      try {
        value = load!();
      } catch {
        // Blocked or broken: start over.
      }
    }
    return value;
  };
  const listeners = new Set<() => void>();
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  };
  return {
    get,
    set: (next: T) => {
      loaded = true;
      value = next;
      listeners.forEach((l) => l());
    },
    use: () =>
      useSyncExternalStore(
        subscribe,
        get,
        () => initial,
      ),
  };
}

// ---------- the stories ----------

const DAY_MS = 24 * 60 * 60_000;
const LIST_KEY = "ngc_stories";
/** Links to the pictures and videos work for at least this long. A list older than this isn't shown again. */
const LINKS_MS = 2 * 60 * 60_000;
/** Strangers are shuffled anew on every visit, but stay put while the page is open, and while a kept list is used. */
let seed = Math.random().toString(36).slice(2);
/** When the list came from the server. */
let listAt = 0;

/** The list as it was last, also after a reload: it's there at once, and brought up to date without anyone noticing. */
const data = store<Stories | null>(null, () => {
  const kept = JSON.parse(localStorage.getItem(LIST_KEY) ?? "null");
  const age = Date.now() - kept?.at;
  // Another person's list, after switching with a backup code, doesn't count.
  if (kept?.owner !== getClientId() || !(age >= 0 && age < LINKS_MS)) {
    localStorage.removeItem(LIST_KEY);
    return null;
  }
  const isUp = (s: Story) => Date.parse(s.at) > Date.now() - DAY_MS;
  const list: Stories = kept.list;
  const stillUp = changePeople(list, (p) => ({ ...p, stories: p.stories.filter(isUp) }));
  const shown = { ...stillUp, mine: list.mine.filter(isUp) };
  ({ seed, at: listAt } = kept);
  return shown;
});

function setList(list: Stories) {
  data.set(list);
  try {
    localStorage.setItem(LIST_KEY, JSON.stringify({ owner: getClientId(), at: listAt, seed, list }));
  } catch {
    // Full or blocked: it's still in memory.
  }
}

let latest = 0;

let refreshing: Promise<void> = Promise.resolve();

/** Gets everything again. Done when the newest data is in, also when another refresh started meanwhile. */
export function refreshStories(): Promise<void> {
  const mine = ++latest;
  refreshing = fetchStories(mine).then(() => (mine === latest ? undefined : refreshing));
  return refreshing;
}

async function fetchStories(mine: number) {
  try {
    // As far as we've scrolled, so the row doesn't get shorter.
    const now = data.get();
    const until = now?.strangers.length ? `&until=${now.next ?? "end"}` : "";
    const friendsOnly = getPrefs().strangerStories ? "" : "&strangers=0";
    const askedAt = Date.now();
    const fresh = await request<Stories>(`?seed=${seed}${until}${friendsOnly}`);
    if (mine !== latest) return;
    listAt = askedAt;
    setList(fresh);
  } catch (err) {
    // Offline: keep showing what we have. A server from before stories: there are none.
    if (String(err).includes("404")) {
      setList({ ready: false, mine: [], friends: [], strangers: [], next: null, hidden: 0 });
    }
  }
}

/** Strangers' stories too, or only friends'. */
export function showStrangers(on: boolean) {
  setPref("strangerStories", on);
  if (!on) change((s) => ({ ...s, strangers: [], next: null }));
  void refreshStories();
}

/** One story, to open it from a chat. Null when it isn't up anymore. */
export async function getStory(id: string): Promise<StoryPerson | null> {
  try {
    const found = await request<{ mine: true; story: Story } | { mine: false; person: StoryPerson }>(
      `/${encodeURIComponent(id)}`,
    );
    return found.mine ? myself([found.story]) : found.person;
  } catch (err) {
    if (String(err).includes("404")) return null;
    throw err;
  }
}

let loadingMore: Promise<boolean> | null = null;

/** Gets the next strangers. Answers whether there are more people now. */
export function loadMoreStories(): Promise<boolean> {
  const after = data.get()?.next;
  if (!after) return Promise.resolve(false);
  loadingMore ??= request<Pick<Stories, "strangers" | "next">>(`/strangers?seed=${seed}&after=${after}`)
    .then((page) => {
      const now = data.get();
      if (!now || now.next !== after) return false; // refreshed meanwhile
      const have = new Set(now.strangers.map((p) => p.id));
      const more = page.strangers.filter((p) => !have.has(p.id));
      setList({ ...now, strangers: [...now.strangers, ...more], next: page.next });
      return more.length > 0;
    })
    .catch(() => false)
    .finally(() => (loadingMore = null));
  return loadingMore;
}

/** Everyone's stories (null while loading), kept fresh while the page is open. */
export function useStories(): Stories | null {
  useEffect(() => {
    void refreshStories();
    const s = getSocket();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshStories();
    };
    const events = ["connect", "stories_changed", "friends_changed"];
    events.forEach((e) => s.on(e, refreshStories));
    /** New counts for one of my own. */
    const onCounted = (now: Pick<Story, "id" | "reactions" | "views">) =>
      change((d) => ({ ...d, mine: d.mine.map((m) => (m.id === now.id ? { ...m, ...now } : m)) }));
    s.on("story_reacted", onCounted);
    s.on("story_viewed", onCounted);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      s.off("story_reacted", onCounted);
      s.off("story_viewed", onCounted);
      events.forEach((e) => s.off(e, refreshStories));
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return data.use();
}

/** Goes through everyone else's stories, dropping people who have none left. */
const changePeople = (s: Stories, fn: (p: StoryPerson) => StoryPerson): Stories => {
  const go = (list: StoryPerson[]) => list.map(fn).filter((p) => p.stories.length);
  return { ...s, friends: go(s.friends), strangers: go(s.strangers) };
};

const change = (fn: (s: Stories) => Stories) => {
  const now = data.get();
  if (now) setList(fn(now));
};

/** My own stories right now, oldest first. */
export const myStories = () => data.get()?.mine ?? [];

/** For the story being shared now. */
let sharingWith: Audience = "friends";

/** Who can see my stories: all of them, whichever one it's changed on. */
export async function setStoryAudience(id: string, audience: Audience) {
  await request<void>(`/${id}`, { method: "PATCH", body: JSON.stringify({ audience }) });
  sharingWith = audience;
  change((s) => ({ ...s, mine: s.mine.map((m) => ({ ...m, audience })) }));
}

export async function deleteStory(id: string) {
  await request<void>(`/${id}`, { method: "DELETE" });
  change((s) => ({ ...s, mine: s.mine.filter((m) => m.id !== id) }));
}

/** Don't show me this person's stories anymore. */
export async function hidePerson(person: StoryPerson) {
  await request<void>(`/${person.stories[0].id}/hide`, { method: "POST" });
  change((s) => ({
    ...changePeople(s, (p) => (p.id === person.id ? { ...p, stories: [] } : p)),
    hidden: s.hidden + 1,
  }));
}

export async function unhideEveryone() {
  await request<void>("/hidden", { method: "DELETE" });
  await refreshStories();
}

export async function reportStory(id: string, reason: string, details: string) {
  await request<void>(`/${id}/report`, { method: "POST", body: JSON.stringify({ reason, details }) });
  change((s) => changePeople(s, (p) => ({ ...p, stories: p.stories.filter((x) => x.id !== id) })));
}

// ---------- reacting and replying ----------

/** Says which story is on screen, and calls back for every reaction others send to it. Returns the way to stop. */
export function watchStory(id: string, onReaction: (emoji: string) => void) {
  const s = getSocket();
  const watch = () => s.emit("story_watch", id);
  const hear = (r: { id: string; emoji: string }) => r.id === id && onReaction(r.emoji);
  if (s.connected) watch();
  s.on("connect", watch); // also after a dropped connection
  s.on("story_reaction", hear);
  return () => {
    s.off("connect", watch);
    s.off("story_reaction", hear);
    if (s.connected) s.emit("story_watch", null);
  };
}

/** Sets my reaction (null removes it). Answers whether it was saved. */
export async function reactToStory(id: string, emoji: string | null): Promise<boolean> {
  try {
    const ok: boolean = await getSocket().timeout(8000).emitWithAck("story_react", { id, emoji });
    if (ok) {
      change((s) =>
        changePeople(s, (p) =>
          p.stories.some((x) => x.id === id)
            ? { ...p, stories: p.stories.map((x) => (x.id === id ? { ...x, myReaction: emoji } : x)) }
            : p,
        ),
      );
    }
    return ok;
  } catch {
    return false;
  }
}

/** Sends a friend request to the person a story is from. If they had sent me one, we're friends right away. */
export async function askFriend(person: StoryPerson, storyId: string): Promise<"asked" | "friends"> {
  const { friendId } = await request<{ friendId: string | null }>(`/${storyId}/friend`, { method: "POST" });
  if (friendId) {
    if (person.name) nameFriendIfUnnamed(friendId, person.name);
    void refreshStories();
    return "friends";
  }
  change((s) => changePeople(s, (p) => (p.id === person.id ? { ...p, asked: true } : p)));
  return "asked";
}

let replies = 0;

/** Answers a friend's story. It becomes a message in the friend chat. Returns why it wasn't sent, or null. */
export function replyToStory(friendId: string, storyId: string, text: string): Promise<string | null> {
  const s = getSocket();
  const tempId = `story-${Date.now().toString(36)}-${++replies}`;
  return new Promise((resolve) => {
    const finish = (problem: string | null) => {
      clearTimeout(timer);
      s.off("dm", sent);
      s.off("dm_failed", failed);
      resolve(problem);
    };
    const sent = ({ msg }: { msg: { tempId?: string } }) => msg.tempId === tempId && finish(null);
    const failed = (f: { tempId: string; reason: string }) => f.tempId === tempId && finish(f.reason);
    const timer = setTimeout(() => finish("no_answer"), 10_000);
    if (!s.connected) return finish("no_answer"); // it would be sent twice if tried again later
    s.on("dm", sent);
    s.on("dm_failed", failed);
    s.emit("dm_send", { friendId, storyId, text, tempId });
  });
}

// ---------- which ones I've seen (this device only) ----------

const SEEN_KEY = "ngc_seen_stories";
const NONE: Record<string, number> = {};
const seen = store<Record<string, number>>(NONE, () => {
  const saved: Record<string, number> = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}");
  return Object.fromEntries(Object.entries(saved).filter(([, at]) => at > Date.now() - DAY_MS));
});

export function markSeen(id: string) {
  const now = seen.get();
  if (now[id]) return;
  const next = { ...now, [id]: Date.now() };
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(next));
  } catch {
    // Full or blocked: it's remembered until the page closes.
  }
  seen.set(next);
}

export const useSeen = () => seen.use();

// ---------- posting ----------

export interface Prepared {
  file: Blob;
  thumb: Blob | null;
  /** A video whose sound couldn't be kept. */
  silent: boolean;
}

/** Shrinks what was picked. Starts as soon as it's picked, so it's often done by the time "Share" is tapped. */
export async function prepareStory(
  file: File,
  /** For a video: the part to keep. */
  clip: Clip | null,
  onProgress: (part: number) => void,
  signal: AbortSignal,
): Promise<Prepared> {
  if (file.type.startsWith("image/")) {
    const { blob } = await shrinkImage(file);
    onProgress(1);
    return { file: blob, thumb: null, silent: false };
  }
  const { blob, thumb, silent } = await shrinkVideo(file, clip, onProgress, signal);
  return { file: blob, thumb, silent };
}

const PROBLEMS: Record<string, string> = {
  not_video: "That file isn't a photo or video we can open.",
  cant_shrink: "This browser can't shrink that video. Try the latest Chrome or Safari, or another video.",
  too_heavy: "That video couldn't be made small enough. Cut it shorter, or try another one.",
  shrink_failed: "That video couldn't be prepared. Try another one.",
  bad_file: "That file can't be used. Try another one.",
  too_many: "You already have 20 stories up. Delete one first.",
  rate_limited: "Too many stories right now. Try again in a few minutes.",
  busy: "The server is busy. Try again in a moment.",
  full: "There's no room for new stories right now. Try again later.",
  not_set_up: "Stories aren't available right now.",
};
export const problemText = (err: unknown) =>
  PROBLEMS[err instanceof VideoError ? err.problem : err instanceof Error ? err.message : ""] ??
  "Couldn't share your story. Check your connection and try again.";

/** My story on its way up: shown as a ring around "Your story", so the app can be used meanwhile. */
export interface Upload {
  /** 0 to 1. */
  progress: number;
  error: string | null;
}
const upload = store<Upload | null>(null);
export const useUpload = () => upload.use();
let retry: (() => void) | null = null;
export const retryUpload = () => retry?.();
export const dismissUpload = () => {
  retry = null;
  upload.set(null);
};

/** Sends it. XMLHttpRequest, because fetch can't say how far an upload has got. */
function send({ file, thumb }: Prepared, audience: Audience, onProgress: (part: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.set("audience", audience);
    form.set("file", file, "story");
    if (thumb) form.set("thumb", thumb, "thumb");
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${SERVER_URL}/api/stories`);
    xhr.setRequestHeader("x-client-id", getClientId());
    xhr.timeout = 4 * 60_000;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status === 201) return resolve();
      let reason = "failed";
      try {
        reason = JSON.parse(xhr.responseText).error;
      } catch {
        // No reason given.
      }
      reject(new Error(reason));
    };
    xhr.onerror = xhr.ontimeout = () => reject(new Error("failed"));
    xhr.send(form);
  });
}

/** Shares a story in the background. `progress` is how far the shrinking is when this is called, and later. */
export async function shareStory(preparing: Promise<Prepared>, shrinking: () => number, audience: Audience) {
  sharingWith = audience;
  retry = () => void shareStory(preparing, shrinking, sharingWith);
  // The first half of the ring is shrinking, the second half sending.
  const show = (progress: number) => upload.set({ progress, error: null });
  show(shrinking() / 2);
  const timer = setInterval(() => show(shrinking() / 2), 200);
  try {
    const ready = await preparing;
    clearInterval(timer);
    await send(ready, sharingWith, (part) => show(0.5 + part * 0.48));
    await refreshStories();
    dismissUpload();
  } catch (err) {
    clearInterval(timer);
    upload.set({ progress: 0, error: problemText(err) });
  }
}
