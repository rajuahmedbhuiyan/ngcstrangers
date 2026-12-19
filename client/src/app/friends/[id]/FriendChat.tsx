"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertsSwitch } from "@/components/AlertsSwitch";
import { ActionsBackdrop } from "@/components/chat/ActionsBackdrop";
import { BackIcon, BanIcon, BookmarkIcon, DotsIcon, FlagIcon, HomeIcon, MuteIcon, PencilIcon, TrashIcon } from "@/components/chat/Icons";
import { Composer } from "@/components/chat/Composer";
import { MessageRow, NotSent, SystemNote } from "@/components/chat/MessageRow";
import { ProfilePhotoSheet } from "@/components/chat/PartnerPhoto";
import { PhotoViewer } from "@/components/chat/Photo";
import { BlockSheet, ReportSheet } from "@/components/chat/SafetySheets";
import { UnsendSheet } from "@/components/chat/UnsendSheet";
import { FriendAvatar } from "@/components/friends/Avatar";
import { Loading } from "@/components/Loading";
import { MenuAction, MenuPopover } from "@/components/MenuPopover";
import { Sheet } from "@/components/Sheet";
import { SwitchRow } from "@/components/SwitchRow";
import { StoryViewer } from "@/components/stories/StoryViewer";
import { afterUnsend, asUnsent, type ChatMessage, type Quote } from "@/lib/chat";
import {
  NOT_FOUND,
  blockFriend,
  chatOnItsWay,
  defaultFriendName,
  forgetChat,
  forgetFriend,
  friendName,
  friendRead,
  getFriend,
  getFriendPhoto,
  isFriendMuted,
  knownChat,
  removeFriend,
  reportFriend,
  saveFriendChat,
  setFriendMuted,
  setFriendName,
  useFriendMuted,
  useFriendNames,
  useKnownFriend,
  type FriendDetail,
  type FriendMessage,
  type FriendProfile,
} from "@/lib/friends";
import { BACK, FORWARD, navOptions } from "@/lib/nav";
import { clearFriendAlert, notifyFriend } from "@/lib/notify";
import { getPrefs } from "@/lib/prefs";
import { genderLabel, type Profile } from "@/lib/profile";
import { ImageLoaderContext, rememberImage, renameImage, shrinkImage } from "@/lib/image";
import { placeBar, type BarPlace } from "@/lib/reactionBar";
import { getSocket, useConnected } from "@/lib/socket";
import { keepAudioUnlocked, playSound } from "@/lib/sound";
import { getStory, type StoryPerson } from "@/lib/stories";
import { useFollowViewport } from "@/lib/useFollowViewport";
import { useStickToBottom } from "@/lib/useStickToBottom";

type Incoming = FriendMessage & { tempId?: string };
/** `key` survives the temp-id → real-id swap; `fresh` marks live messages so they animate in. */
type Line = ChatMessage & { key?: string; fresh?: boolean };

const draftKey = (id: string) => `ngc_draft_${id}`;
const readDraft = (id: string) => {
  try {
    return localStorage.getItem(draftKey(id)) ?? "";
  } catch {
    return "";
  }
};
const writeDraft = (id: string, text: string) => {
  try {
    if (text) localStorage.setItem(draftKey(id), text);
    else localStorage.removeItem(draftKey(id));
  } catch {}
};

const toReactions = (r: FriendMessage["reactions"]) => r && { me: r.me, stranger: r.friend };
const toLine = (m: FriendMessage): ChatMessage => ({
  id: m.id,
  from: m.from === "me" ? "me" : "stranger",
  text: m.text,
  at: m.at,
  status: m.from === "me" ? "sent" : undefined,
  replyTo: m.replyTo && { ...m.replyTo, from: m.replyTo.from === "me" ? "me" : "stranger" },
  reactions: toReactions(m.reactions),
  image: m.image,
  unsent: m.unsent,
});

/**
 * The server's messages, plus what it didn't know yet when it was asked: ones that came in or were sent meanwhile.
 * Keeps `key` and `fresh`, so nothing that's already on screen blinks.
 */
function withNewer(shown: Line[], loaded: ChatMessage[], askedAt: string): Line[] {
  const before = new Map(shown.map((l) => [l.id, l]));
  const ids = new Set(loaded.map((m) => m.id));
  const last = loaded.at(-1)?.at ?? "";
  return [
    ...loaded.map((m) => ({ ...m, key: before.get(m.id)?.key, fresh: before.get(m.id)?.fresh })),
    ...shown.filter((l) => !ids.has(l.id) && l.at >= (l.status === "sending" || l.status === "failed" ? askedAt : last)),
  ];
}

let tempCounter = 0;
const PHOTO_TEXT = "📷 Photo";

/** Photos in a friend chat are stored with it on the server: fetched over HTTP. */
export function FriendChat({ id: idPromise }: { id: Promise<string> }) {
  const id = use(idPromise);
  const load = useCallback((messageId: string) => getFriendPhoto(id, messageId), [id]);
  return (
    <ImageLoaderContext value={load}>
      <FriendChatView id={idPromise} />
    </ImageLoaderContext>
  );
}

function FriendChatView({ id: idPromise }: { id: Promise<string> }) {
  const id = use(idPromise);
  const router = useRouter();
  const names = useFriendNames();
  const muted = useFriendMuted(id);
  const connected = useConnected();

  // Loaded ahead from the friends list, or opened before: there right away, and brought up to date below.
  const [known] = useState(() => knownChat(id));
  const [meta, setMeta] = useState<({ since: string; online: boolean } & Partial<Profile>) | null>(known ?? null);
  const [messages, setMessages] = useState<Line[]>(() => known?.messages.map(toLine) ?? []);
  const [theirLastRead, setTheirLastRead] = useState<string | null>(known?.theirLastRead ?? null);
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);
  const [draft, setDraft] = useState("");
  // Restore the unsent draft for this friend (kept across reloads and visits).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after mount
    setDraft(readDraft(id));
  }, [id]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheet, setSheet] = useState<"rename" | "photo" | "report" | "block" | "remove" | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const jumpTo = (msgId: string) => {
    document.getElementById(`msg-${msgId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightId(msgId);
    clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlightId(null), 1800);
  };
  const [renameValue, setRenameValue] = useState("");
  const [replyTo, setReplyTo] = useState<Quote | null>(null);
  /** The photo open full screen. */
  const [photo, setPhoto] = useState<ChatMessage | null>(null);
  /** My message that's about to be taken back, once they say yes. */
  const [unsending, setUnsending] = useState<ChatMessage | null>(null);
  /** The message whose reaction bar is open. */
  /** iPhone: the page sits exactly above the keyboard, header included. */
  const pageRef = useRef<HTMLDivElement>(null);
  useFollowViewport(pageRef);
  const [active, setActive] = useState<{ id: string; bar: BarPlace } | null>(null);
  const live = !!meta && !removed && connected;

  const messagesRef = useRef<Line[]>([]);
  const unsentIds = useRef(new Set<string>());
  const lastReadSent = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const typingSent = useRef(false);
  const lastTypingPing = useRef(0);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const theirTypingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** Who it is, from the friends list while the chat is still loading. */
  const listed = useKnownFriend(id);
  const person = meta ?? listed;
  const name = person ? friendName(names[id], person) : (names[id] ?? "Friend");
  const gender = genderLabel(person?.gender ?? null);
  const nameRef = useRef(name);
  useEffect(() => {
    nameRef.current = name;
  }, [name]);

  const show = useCallback((d: FriendDetail, askedAt: string) => {
    setMeta({ since: d.since, online: d.online, name: d.name, gender: d.gender, photo: d.photo });
    // One can be taken back while the chat is loading.
    const loaded = d.messages.map(toLine).map((m) => (unsentIds.current.has(m.id) ? asUnsent(m) : m));
    setMessages((prev) => withNewer(prev, loaded, askedAt));
    setTheirLastRead(d.theirLastRead);
    setError(null);
  }, []);

  const friendGone = useCallback(() => {
    forgetFriend(id);
    setRemoved(true);
    setReplyTo(null);
    setActive(null);
  }, [id]);

  const load = useCallback(() => {
    const askedAt = new Date().toISOString();
    return getFriend(id)
      .then((d) => show(d, askedAt))
      .catch((e: Error) => {
        if (e.message === NOT_FOUND) friendGone();
        setError(e.message);
      });
  }, [id, show, friendGone]);

  /** Tell the friend we've read up to their latest message (only while visible). */
  const markRead = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    void clearFriendAlert(id);
    const last = messagesRef.current.findLast((m) => m.from === "stranger");
    if (last) friendRead(id);
    if (last && last.id !== lastReadSent.current) {
      lastReadSent.current = last.id;
      getSocket().emit("dm_read", id);
    }
  }, [id]);

  useEffect(() => {
    messagesRef.current = messages;
    markRead();
  }, [messages, markRead]);

  useEffect(() => {
    // Opened while it was still loading ahead: show that one, unless the newer one wins.
    const openedAt = new Date().toISOString();
    let settled = false;
    chatOnItsWay(id)?.then((d) => d && !settled && show(d, openedAt));
    void load().finally(() => (settled = true));
    const socket = getSocket();

    const onDm = ({ friendId, msg }: { friendId: string; msg: Incoming }) => {
      if (friendId !== id) return;
      const { tempId, ...m } = msg;
      if (tempId && m.image) renameImage(tempId, m.id);
      const line: Line = { ...toLine(m), fresh: true };
      setMessages((prev) => {
        // Already loaded with the rest: only its "Sending…" copy has to go.
        if (prev.some((x) => x.id === line.id)) return tempId ? prev.filter((x) => x.id !== tempId) : prev;
        const i = tempId ? prev.findIndex((x) => x.id === tempId) : -1;
        if (i === -1) return [...prev, line];
        const next = prev.slice();
        next[i] = { ...line, key: prev[i].key ?? prev[i].id };
        return next;
      });
      if (m.from === "friend") {
        setTyping(false);
        if (!isFriendMuted(id)) {
          if (getPrefs().sound) playSound("message");
          notifyFriend(`${nameRef.current}: ${m.text.slice(0, 120)}`);
        }
      }
    };
    const onFailed = ({ friendId, tempId, reason }: { friendId: string; tempId: string; reason: string }) => {
      if (friendId === id)
        setMessages((prev) => prev.map((x) => (x.id === tempId ? { ...x, status: "failed", failReason: reason } : x)));
    };
    const onTyping = ({ friendId, typing: t }: { friendId: string; typing: boolean }) => {
      if (friendId !== id) return;
      clearTimeout(theirTypingTimer.current);
      setTyping(t);
      if (t) theirTypingTimer.current = setTimeout(() => setTyping(false), 6000);
    };
    const onRead = ({ friendId, at }: { friendId: string; at: string }) => {
      if (friendId === id) setTheirLastRead(at);
    };
    const onPresence = ({ friendId, online }: { friendId: string; online: boolean }) => {
      if (friendId === id) setMeta((m) => (m ? { ...m, online } : m));
    };
    const onProfile = ({ friendId, ...profile }: FriendProfile) => {
      if (friendId === id) setMeta((m) => (m ? { ...m, ...profile } : m));
    };
    const onRemoved = ({ friendId }: { friendId: string }) => {
      if (friendId === id) friendGone();
    };
    const onReaction = (r: { friendId: string; messageId: string; reactions: FriendMessage["reactions"] }) => {
      if (r.friendId === id)
        setMessages((prev) =>
          prev.map((x) => (x.id === r.messageId ? { ...x, reactions: toReactions(r.reactions) } : x)),
        );
    };
    const onUnsent = ({ friendId, messageId }: { friendId: string; messageId: string }) => {
      if (friendId !== id) return;
      forgetChat(id); // the copy kept for opening it quickly still has it
      unsentIds.current.add(messageId);
      setMessages((prev) => prev.map((x) => afterUnsend(x, messageId)));
      setActive((a) => (a?.id === messageId ? null : a));
      setPhoto((p) => (p?.id === messageId ? null : p));
      setReplyTo((r) => (r?.id === messageId ? null : r));
    };
    const closeBar = () => setActive(null);

    socket.on("dm", onDm);
    socket.on("dm_failed", onFailed);
    socket.on("dm_reaction", onReaction);
    socket.on("dm_unsent", onUnsent);
    socket.on("disconnect", closeBar);
    socket.on("dm_typing", onTyping);
    socket.on("dm_read", onRead);
    socket.on("friend_presence", onPresence);
    socket.on("friend_profile", onProfile);
    socket.on("friend_removed", onRemoved);
    socket.on("connect", load); // catch up on anything missed while offline
    document.addEventListener("visibilitychange", markRead);
    window.addEventListener("focus", markRead);
    const stopAudioWake = keepAudioUnlocked();
    return () => {
      settled = true;
      socket.off("dm", onDm);
      socket.off("dm_failed", onFailed);
      socket.off("dm_reaction", onReaction);
      socket.off("dm_unsent", onUnsent);
      socket.off("disconnect", closeBar);
      closeBar();
      socket.off("dm_typing", onTyping);
      socket.off("dm_read", onRead);
      socket.off("friend_presence", onPresence);
      socket.off("friend_profile", onProfile);
      socket.off("friend_removed", onRemoved);
      socket.off("connect", load);
      document.removeEventListener("visibilitychange", markRead);
      window.removeEventListener("focus", markRead);
      stopAudioWake();
      clearTimeout(typingTimer.current);
      clearTimeout(theirTypingTimer.current);
    };
  }, [id, load, show, friendGone, markRead]);

  // Keep the newest message in view unless the user scrolled up.
  const count = messages.length;
  const { atBottom, glide } = useStickToBottom(scrollRef, count);
  const countBefore = useRef(0);
  useEffect(() => {
    const fewer = count < countBefore.current;
    countBefore.current = count;
    if (count === 0 || fewer) return; // one was deleted: stay where they're reading
    if (atBottom.current || messagesRef.current.at(-1)?.from === "me") glide();
  }, [count, atBottom, glide]);

  const stopTyping = useCallback(() => {
    clearTimeout(typingTimer.current);
    if (typingSent.current) {
      typingSent.current = false;
      getSocket().emit("dm_typing", { friendId: id, typing: false });
    }
  }, [id]);

  const onDraftChange = (value: string) => {
    setDraft(value);
    writeDraft(id, value);
    if (!value.trim()) return stopTyping();
    const now = Date.now();
    if (!typingSent.current || now - lastTypingPing.current > 2000) {
      typingSent.current = true;
      lastTypingPing.current = now;
      getSocket().emit("dm_typing", { friendId: id, typing: true });
    }
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(stopTyping, 4000);
  };

  const send = () => {
    const text = draft.trim();
    if (!text || !live || !getSocket().connected) return;
    const tempId = `tmp-${Date.now().toString(36)}-${++tempCounter}`;
    setMessages((prev) => [
      ...prev,
      {
        id: tempId,
        key: tempId,
        fresh: true,
        from: "me",
        text,
        at: new Date().toISOString(),
        status: "sending",
        replyTo,
      },
    ]);
    getSocket().emit("dm_send", { friendId: id, text, tempId, replyTo: replyTo?.id ?? null });
    setDraft("");
    writeDraft(id, "");
    setReplyTo(null);
    stopTyping();
  };

  const openActions = (msgId: string, el: HTMLElement) => {
    if (active?.id === msgId) return setActive(null);
    setActive({ id: msgId, bar: placeBar(el, scrollRef.current) });
  };

  // ---------- the story a message answers ----------

  const [story, setStory] = useState<StoryPerson | null>(null);
  const [notice, setNotice] = useState<{ text: string; wait?: boolean } | null>(null);
  /** The one tapped last: an answer for an earlier one comes too late. */
  const wanted = useRef<string | null>(null);
  // The page stays alive in the background: don't come back to an open story.
  useLayoutEffect(
    () => () => {
      wanted.current = null;
      setStory(null);
      setNotice(null);
    },
    [],
  );
  useEffect(() => {
    if (!notice || notice.wait) return;
    const t = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(t);
  }, [notice]);
  const openStory = async (storyId: string) => {
    if (wanted.current === storyId) return;
    wanted.current = storyId;
    setNotice({ text: "Opening story…", wait: true });
    let note: string | null = null;
    let found: StoryPerson | null = null;
    try {
      found = await getStory(storyId);
      if (!found) note = "This story isn't up anymore.";
    } catch {
      note = "Couldn't open the story. Check your connection.";
    }
    if (wanted.current !== storyId) return;
    wanted.current = null;
    setNotice(note ? { text: note } : null);
    setStory(found);
  };

  /** Shrinks the photo here (under 200 KB), then it's stored with this chat. */
  const sendPhoto = async (file: File) => {
    if (!live || !getSocket().connected) return;
    const tempId = `tmp-${Date.now().toString(36)}-${++tempCounter}`;
    const reply = replyTo;
    setReplyTo(null);
    const base: Line = {
      id: tempId,
      key: tempId,
      fresh: true,
      from: "me",
      text: PHOTO_TEXT,
      at: new Date().toISOString(),
      replyTo: reply,
    };
    let shrunk;
    try {
      shrunk = await shrinkImage(file);
    } catch {
      return setMessages((prev) => [...prev, { ...base, status: "failed", failReason: "bad_image" }]);
    }
    rememberImage(tempId, shrunk.blob);
    setMessages((prev) => [...prev, { ...base, status: "sending", image: { w: shrunk.w, h: shrunk.h } }]);
    getSocket().emit("dm_image", {
      friendId: id,
      data: await shrunk.blob.arrayBuffer(),
      w: shrunk.w,
      h: shrunk.h,
      tempId,
      replyTo: reply?.id ?? null,
    });
    // No answer at all (e.g. a server without photo support): don't leave it on "Sending…" forever.
    setTimeout(() => {
      setMessages((prev) =>
        prev.map((x) =>
          x.id === tempId && x.status === "sending" ? { ...x, status: "failed", failReason: "no_answer" } : x,
        ),
      );
    }, 20_000);
  };

  /** Shown right away; the server's answer follows. The same emoji again removes it. */
  const react = (msgId: string, emoji: string) => {
    setActive(null);
    const msg = messages.find((m) => m.id === msgId);
    if (!msg || !live) return;
    const next = msg.reactions?.me === emoji ? null : emoji;
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, reactions: { ...m.reactions, me: next ?? undefined } } : m)),
    );
    getSocket().emit("dm_react", { friendId: id, messageId: msgId, emoji: next }, (ok: boolean) => {
      if (!ok) load(); // not saved: show what really is
    });
  };

  const askUnsend = (msg: ChatMessage) => {
    setActive(null);
    setUnsending(msg);
  };

  const startReply = (msg: ChatMessage) => {
    if (!live) return;
    setReplyTo({ id: msg.id, from: msg.from, text: msg.text });
    setActive(null);
    inputRef.current?.focus({ preventScroll: true });
  };

  // Esc: close the reaction bar → cancel the reply (menus and sheets handle their own Esc)
  useEffect(() => {
    if (menuOpen || sheet || (!active && !replyTo)) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      if (active) setActive(null);
      else setReplyTo(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, replyTo, menuOpen, sheet]);

  const [saving, setSaving] = useState(false);
  /** The copy in my saved chats, and the last message that's in it. */
  const [saved, setSaved] = useState<{ id: string; last: string } | null>(null);
  const lastId = messages.findLast((m) => m.status !== "sending" && m.status !== "failed")?.id;
  const isSaved = !!saved && saved.last === lastId;
  const saveChat = async () => {
    if (saving || !lastId) return;
    setSaving(true);
    try {
      setSaved({ id: await saveFriendChat(id), last: lastId });
      setNotice({ text: "Chat saved!" });
    } catch {
      setNotice({ text: "Couldn't save the chat. Try again." });
    } finally {
      setSaving(false);
    }
  };

  /** After removing, blocking or reporting: nothing of this friend stays behind. */
  const goodbye = () => {
    writeDraft(id, "");
    setFriendMuted(id, false);
    forgetFriend(id);
    router.push("/", navOptions("/"));
  };

  const confirmRemove = async () => {
    try {
      await removeFriend(id);
      goodbye();
    } catch {
      setError("Couldn't remove this friend. Try again.");
      setSheet(null);
    }
  };

  // Seen / Sent under my latest message.
  const lastMine = messages.findLastIndex((m) => m.from === "me" && m.status !== "failed" && !m.unsent);
  const receipt = (i: number) => {
    if (i !== lastMine) return null;
    const m = messages[i];
    if (m.status === "sending") return "Sending…";
    return theirLastRead && new Date(theirLastRead) >= new Date(m.at) ? "Seen" : "Sent";
  };

  const status = removed
    ? "No longer friends"
    : !connected
      ? "Reconnecting…"
      : typing
        ? "Typing…"
        : meta?.online
          ? "Online"
          : "Offline";

  return (
    <div
      ref={pageRef}
      className="flex h-dvh flex-col bg-[radial-gradient(var(--dot)_1px,transparent_1px)] bg-size-[22px_22px]"
    >
      <header className={`px-3 pt-3 sm:px-4 ${menuOpen ? "relative z-50" : ""}`}>
        <div className="relative mx-auto flex w-full max-w-3xl items-center gap-2 rounded-[28px] border border-line bg-surface/85 py-2.5 pr-3 pl-2 shadow-lg shadow-black/20 backdrop-blur">
          <Link
            href="/"
            transitionTypes={BACK}
            aria-label="Back"
            className="flex size-10 shrink-0 items-center justify-center rounded-full text-fg-2 hover:bg-fg/5"
          >
            <BackIcon />
          </Link>
          <FriendAvatar
            id={id}
            name={name}
            photo={person?.photo}
            onOpenPhoto={() => setSheet("photo")}
            online={removed ? undefined : meta?.online}
          />
          <button
            type="button"
            onClick={() => {
              setRenameValue(names[id] ?? "");
              setSheet("rename");
            }}
            className="ml-1 flex min-w-0 flex-1 items-center rounded-2xl py-1 text-left"
            title="Rename"
          >
            <span className="min-w-0">
              <span className="block truncate font-semibold">
                {name}
                {gender && <span className="font-normal text-muted"> · {gender}</span>}
              </span>
              <span
                className={`block text-sm ${!connected ? "text-warn-fg" : typing ? "text-accent-fg" : meta?.online ? "text-ok-fg" : "text-muted"}`}
              >
                {meta || error ? (
                  status
                ) : (
                  <span className="flex h-5 items-center">
                    <span className="h-3 w-14 animate-pulse rounded-full bg-fg/10" />
                  </span>
                )}
              </span>
            </span>
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label="Menu"
              aria-expanded={menuOpen}
              className={`flex size-10 items-center justify-center rounded-full text-fg-2 transition hover:bg-fg/5 ${
                menuOpen ? "bg-fg/10" : ""
              }`}
            >
              <DotsIcon />
            </button>
            <MenuPopover open={menuOpen} onClose={() => setMenuOpen(false)} label="Friend menu">
              {!removed && (
                <MenuAction
                  onSelect={() => {
                    setRenameValue(names[id] ?? "");
                    setSheet("rename");
                  }}
                >
                  <PencilIcon className="size-5 text-muted" /> Rename
                </MenuAction>
              )}
              {!removed &&
                lastId &&
                (isSaved ? (
                  <MenuAction
                    className="text-ok-fg"
                    onSelect={() => router.push(`/saved/${saved.id}`, { transitionTypes: FORWARD })}
                  >
                    <BookmarkIcon /> Saved ✓ · View chat
                  </MenuAction>
                ) : (
                  <MenuAction onSelect={() => void saveChat()}>
                    <BookmarkIcon className="size-5 shrink-0 text-muted" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span>{saving ? "Saving…" : saved ? "Save again" : "Save chat"}</span>
                      <span className="text-[13px] font-normal text-muted">Messages only, not photos</span>
                    </span>
                  </MenuAction>
                ))}
              {!removed && (
                <>
                  <AlertsSwitch note="Even with site closed" />
                  <SwitchRow
                    icon={MuteIcon}
                    label="Mute"
                    note="Only this friend"
                    on={muted}
                    onClick={() => setFriendMuted(id, !muted)}
                  />
                  <div className="mx-3 my-1.5 h-px bg-line-strong" />
                  <MenuAction className="text-danger-fg" onSelect={() => setSheet("report")}>
                    <FlagIcon /> Report friend
                  </MenuAction>
                  <MenuAction className="text-danger-fg" onSelect={() => setSheet("block")}>
                    <BanIcon /> Block friend
                  </MenuAction>
                  <MenuAction className="text-danger-fg" onSelect={() => setSheet("remove")}>
                    <TrashIcon /> Remove friend
                  </MenuAction>
                  <div className="mx-3 my-1.5 h-px bg-line-strong" />
                </>
              )}
              <MenuAction onSelect={() => router.push("/", navOptions("/"))}>
                <HomeIcon className="size-5 text-muted" /> Home
              </MenuAction>
            </MenuPopover>
          </div>
        </div>
      </header>

      <main ref={scrollRef} className="flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 pt-5 pb-1">
          {error && !meta ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
              <p className="text-danger-fg">{error}</p>
              <Link href="/" transitionTypes={BACK} className="rounded-full bg-surface-2 px-5 py-2.5 font-semibold">
                Go home
              </Link>
            </div>
          ) : !meta ? (
            <Loading />
          ) : (
            <>
              <SystemNote>
                Friends since{" "}
                {new Date(meta.since).toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" })}
              </SystemNote>
              {messages.map((m, i) => {
                const r = receipt(i);
                const prev = messages[i - 1];
                const groupFirst = !(prev && prev.from === m.from && !receipt(i - 1));
                return (
                  <div key={m.key ?? m.id} className={groupFirst ? "mt-3" : "mt-0.5"}>
                    <MessageRow
                      msg={m}
                      interactive={live}
                      active={active?.id === m.id}
                      bar={active?.id === m.id ? active.bar : undefined}
                      onOpenActions={openActions}
                      onReact={react}
                      onReply={startReply}
                      onUnsend={askUnsend}
                      groupFirst={groupFirst}
                      animate={!!m.fresh}
                      highlighted={highlightId === m.id}
                      onJumpTo={jumpTo}
                      onOpenStory={(storyId) => void openStory(storyId)}
                      theirName={name}
                      onOpenPhoto={setPhoto}
                    />
                    {m.status === "failed" && (
                      <NotSent
                        reason={m.failReason}
                        onDelete={() =>
                          setMessages((prev) => prev.filter((x) => !(x.id === m.id && x.status === "failed")))
                        }
                      />
                    )}
                    {r && (
                      <p
                        key={r}
                        className={`mt-1 pr-2 text-right text-xs font-semibold [animation:fade-in_250ms_ease-out] ${
                          r === "Seen" ? "text-accent-fg" : "text-subtle"
                        }`}
                      >
                        {r}
                      </p>
                    )}
                  </div>
                );
              })}
              {removed && (
                <div className="mt-3">
                  <SystemNote tone="alert">This friendship was removed.</SystemNote>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {active && <ActionsBackdrop messageId={active.id} scrollRef={scrollRef} onClose={() => setActive(null)} />}

      {photo && (
        <PhotoViewer
          msg={photo}
          onClose={() => setPhoto(null)}
          onReact={live && photo.status !== "sending" && photo.status !== "failed" ? react : undefined}
          onReply={live && photo.status !== "sending" && photo.status !== "failed" ? startReply : undefined}
          onUnsend={live && photo.status !== "sending" && photo.status !== "failed" ? askUnsend : undefined}
        />
      )}

      {unsending && (
        <UnsendSheet
          onClose={() => setUnsending(null)}
          onUnsend={() =>
            getSocket().timeout(8000).emitWithAck("dm_unsend", { friendId: id, messageId: unsending.id })
          }
        />
      )}

      {story && <StoryViewer people={[story]} start={0} startOf={() => 0} onClose={() => setStory(null)} />}

      {notice && (
        <div className="relative">
          <p
            role="status"
            // Opening is usually so fast that there's nothing to say: that one waits a moment before it shows.
            className={`absolute bottom-2 left-1/2 z-20 w-max max-w-[90%] -translate-x-1/2 rounded-full border border-line-strong bg-surface px-4 py-2.5 text-sm font-medium shadow-lg ${
              notice.wait ? "[animation:fade-in_200ms_400ms_both]" : "[animation:fade-in_200ms]"
            }`}
          >
            {notice.text}
          </p>
        </div>
      )}

      <Composer
        onPickImage={sendPhoto}
        ref={inputRef}
        draft={draft}
        onDraftChange={onDraftChange}
        onSend={send}
        enabled={live}
        placeholder={removed ? "You're no longer friends" : connected ? `Message ${name}` : "You're offline"}
        replyTo={replyTo}
        onCancelReply={() => setReplyTo(null)}
        onShowReply={jumpTo}
        theirName={name}
        typingName={typing && !removed && connected ? name : null}
      />

      {sheet === "photo" && person?.photo && (
        <ProfilePhotoSheet photo={person.photo} name={name} gender={gender} onClose={() => setSheet(null)} />
      )}

      {sheet === "rename" && (
        <Sheet onClose={() => setSheet(null)} label="Rename friend">
          {(close) => (
            <>
              <h2 className="text-lg font-semibold">Rename friend</h2>
              <p className="mt-1 text-sm text-muted">Only you see this name, and only on this device.</p>
              <form
                className="mt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  setFriendName(id, renameValue);
                  close();
                }}
              >
                <input
                  autoFocus
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  maxLength={40}
                  placeholder={meta ? meta.name || defaultFriendName(meta.since) : "Name"}
                  className="w-full rounded-2xl border border-line-strong bg-surface-2/50 px-4 py-3 text-[15px] outline-none placeholder:text-subtle focus:border-violet-500"
                />
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={close}
                    className="rounded-2xl bg-surface-2 py-3 font-semibold hover:bg-surface-3"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-2xl bg-linear-to-r from-violet-600 to-fuchsia-600 py-3 font-semibold text-white"
                  >
                    Save
                  </button>
                </div>
              </form>
            </>
          )}
        </Sheet>
      )}

      {sheet === "report" && (
        <ReportSheet
          title={`Report ${name}`}
          note="This also blocks them and removes this chat for both of you. Recent messages are included so we can review."
          onClose={() => setSheet(null)}
          onSubmit={async (reason, details) => {
            try {
              await reportFriend(id, reason, details);
            } catch {
              return "Could not send report. Try again.";
            }
            goodbye();
            return null;
          }}
        />
      )}

      {sheet === "block" && (
        <BlockSheet
          who={name}
          note="This removes them and this chat for both of you, and you won't be matched again. They won't be told they were blocked."
          onClose={() => setSheet(null)}
          onConfirm={async () => {
            try {
              await blockFriend(id);
            } catch {
              return "Could not block them. Try again.";
            }
            goodbye();
            return null;
          }}
        />
      )}

      {sheet === "remove" && (
        <Sheet onClose={() => setSheet(null)} label="Remove friend">
          {(close) => (
            <>
              <h2 className="text-lg font-semibold">Remove {name}?</h2>
              <p className="mt-1 text-sm text-muted">
                You&apos;ll both lose this conversation and won&apos;t be able to message each other again.
              </p>
              {lastId && (
                <button
                  type="button"
                  onClick={() => void saveChat()}
                  disabled={saving || isSaved}
                  className={`mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-surface-2/70 py-3 font-semibold transition hover:bg-surface-2 ${
                    isSaved ? "text-ok-fg" : "disabled:opacity-50"
                  }`}
                >
                  <BookmarkIcon />{" "}
                  {saving ? "Saving…" : isSaved ? "Saved ✓ It's in your saved chats" : "Save chat first (without photos)"}
                </button>
              )}
              {notice && !isSaved && (
                <p role="alert" className="mt-2 text-center text-sm text-danger-fg">
                  {notice.text}
                </p>
              )}
              <div className="mt-5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={close}
                  className="rounded-2xl bg-surface-2 py-3 font-semibold hover:bg-surface-3"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmRemove}
                  className="rounded-2xl bg-rose-600 py-3 font-semibold text-white hover:bg-rose-500"
                >
                  Remove
                </button>
              </div>
            </>
          )}
        </Sheet>
      )}
    </div>
  );
}
