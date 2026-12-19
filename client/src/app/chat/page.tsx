"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ActionsBackdrop } from "@/components/chat/ActionsBackdrop";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { Composer } from "@/components/chat/Composer";
import { BookmarkIcon, RefreshIcon } from "@/components/chat/Icons";
import { AwayNotice, MessageRow, NotSent, SystemNote } from "@/components/chat/MessageRow";
import { FriendPrompt, type FriendState } from "@/components/chat/FriendPrompt";
import { SearchingArt } from "@/components/chat/SearchingArt";
import { BlockSheet, ReportSheet } from "@/components/chat/SafetySheets";
import { ProfileSheet } from "@/components/chat/ProfileSheet";
import { PhotoViewer } from "@/components/chat/Photo";
import { UnsendSheet } from "@/components/chat/UnsendSheet";
import { FriendsSheet } from "@/components/friends/FriendsSheet";
import { PageTransition } from "@/components/PageTransition";
import { Sheet } from "@/components/Sheet";
import { navOptions } from "@/lib/nav";
import { notify } from "@/lib/notify";
import { getPrefs } from "@/lib/prefs";
import { genderLabel, type Profile } from "@/lib/profile";
import { ImageLoaderContext, rememberImage, renameImage, shrinkImage, type Shrunk } from "@/lib/image";
import { nameFriendIfUnnamed, useFriendNames } from "@/lib/friends";
import { placeBar, type BarPlace } from "@/lib/reactionBar";
import { keepAudioUnlocked, playSound } from "@/lib/sound";
import { afterUnsend, type ChatMessage, type Quote, type Reactions } from "@/lib/chat";
import { getSocket, reconnectNow } from "@/lib/socket";
import { useBackGuard } from "@/lib/useBackGuard";
import { useFollowViewport } from "@/lib/useFollowViewport";
import { useStickToBottom } from "@/lib/useStickToBottom";

// ---------- types ----------

type Status = "connecting" | "searching" | "chatting" | "ended";
type EndReason = "you" | "stranger" | "stranger_disconnected" | "connection" | "taken" | "blocked" | "reported";
type Item =
  // `key` stays the same when the server swaps our temp id for the real one, so the bubble doesn't remount.
  // `fresh` marks messages that arrived live (they animate in); resumed history doesn't.
  | { kind: "msg"; key: string; fresh: boolean; msg: ChatMessage }
  | { kind: "note"; id: string; text: string; tone: "muted" | "alert" }
  | { kind: "friend"; id: string };
type SaveResult = { ok: true; id: string } | { ok: false; error: string };
type Incoming = ChatMessage & { tempId?: string };

interface ResumeSnapshot {
  roomId: string;
  ended: { byMe: boolean; reason: "left" | "disconnected" } | null;
  messages: Incoming[];
  seenUpTo: string | null;
  partnerAway: boolean;
  friend: FriendState;
  /** Name / gender / photo the stranger chose to show (older servers don't send it). */
  partner?: Profile;
}

interface State {
  status: Status;
  endReason: EndReason | null;
  items: Item[];
  seenUpTo: string | null;
  strangerTyping: boolean;
  strangerAway: boolean;
  reconnecting: boolean;
  friend: FriendState | null;
  partner: Profile | null;
}

type Action =
  | { type: "searching" }
  | { type: "matched"; partner: Profile | null }
  | { type: "partner_profile"; partner: Profile }
  | { type: "resumed"; snap: ResumeSnapshot }
  | { type: "local_send"; msg: ChatMessage }
  | { type: "message"; msg: Incoming }
  | { type: "failed"; tempId: string; reason: string }
  | { type: "delete_failed"; tempId: string }
  | { type: "unsent"; id: string }
  | { type: "reaction"; messageId: string; reactions: Reactions }
  | { type: "seen"; id: string }
  | { type: "typing"; value: boolean }
  | { type: "away"; value: boolean }
  | { type: "reconnecting"; value: boolean }
  | { type: "ended"; reason: EndReason }
  | { type: "reopened" }
  | { type: "note"; text: string; tone?: "muted" | "alert" }
  | { type: "friend_state"; state: FriendState };

/** What to call the stranger: the name they chose, or just "Stranger". */
const whoOf = (partner: Profile | null) => partner?.name || "Stranger";

const endNote = (reason: EndReason, who: string): { text: string; tone: "muted" | "alert" } => END_NOTE(who)[reason];
const END_NOTE = (who: string): Record<EndReason, { text: string; tone: "muted" | "alert" }> => ({
  you: { text: "You left the chat.", tone: "muted" },
  stranger: { text: `${who} left the chat.`, tone: "alert" },
  stranger_disconnected: { text: `${who} disconnected.`, tone: "alert" },
  connection: { text: "Connection lost.", tone: "alert" },
  taken: { text: "This chat was opened in another tab.", tone: "muted" },
  blocked: {
    text: "You blocked the stranger. You won't be matched again.",
    tone: "muted",
  },
  reported: {
    text: "Report sent. You won't be matched with them again.",
    tone: "muted",
  },
});

const TOKEN_KEY = "ngc_chat_token";
const DRAFT_KEY = "ngc_draft";

const saveDraft = (text: string) => {
  try {
    if (text) sessionStorage.setItem(DRAFT_KEY, text);
    else sessionStorage.removeItem(DRAFT_KEY);
  } catch {}
};
const loadDraft = () => {
  try {
    return sessionStorage.getItem(DRAFT_KEY) ?? "";
  } catch {
    return "";
  }
};
let noteCounter = 0;
const note = (text: string, tone: "muted" | "alert" = "muted"): Item => ({
  kind: "note",
  id: `note-${++noteCounter}`,
  text,
  tone,
});
/** Photos still on their way (by temp id), so they can be sent again after a reconnect. */
const pendingPhotos = new Map<string, Shrunk>();
const PHOTO_TEXT = "📷 Photo";

/** How long a photo may stay "Sending…" before it counts as not sent (e.g. a server without photo support). */
const PHOTO_ANSWER_MS = 20_000;
const photoTimers = new Map<string, ReturnType<typeof setTimeout>>();

const emitPhoto = async (tempId: string, p: Shrunk, replyTo: string | null, onNoAnswer: () => void) => {
  clearTimeout(photoTimers.get(tempId));
  photoTimers.set(
    tempId,
    setTimeout(() => {
      photoTimers.delete(tempId);
      if (pendingPhotos.delete(tempId)) onNoAnswer();
    }, PHOTO_ANSWER_MS),
  );
  getSocket().emit("image", { data: await p.blob.arrayBuffer(), w: p.w, h: p.h, tempId, replyTo });
};
/** The server answered (sent or refused): stop waiting. */
const photoAnswered = (tempId: string) => {
  clearTimeout(photoTimers.get(tempId));
  photoTimers.delete(tempId);
  pendingPhotos.delete(tempId);
};

/** Stranger-chat photos live only in the server's memory: ask for them over the socket. */
const loadStrangerPhoto = async (id: string) => {
  const r: { type: string; data: ArrayBuffer } | null = await getSocket().timeout(10_000).emitWithAck("get_image", id);
  return r ? new Blob([r.data], { type: r.type }) : null;
};

let tempCounter = 0;
const newTempId = () => `tmp-${Date.now().toString(36)}-${++tempCounter}`;

const fresh: Omit<State, "status"> = {
  endReason: null,
  items: [],
  seenUpTo: null,
  strangerTyping: false,
  strangerAway: false,
  reconnecting: false,
  friend: null,
  partner: null,
};

function mapMsg(items: Item[], id: string, fn: (m: ChatMessage) => ChatMessage): Item[] {
  return items.map((it) => (it.kind === "msg" && it.msg.id === id ? { ...it, msg: fn(it.msg) } : it));
}

/** My messages still waiting to be sent that the server never got. */
function unsent(items: Item[], snap: ResumeSnapshot): Extract<Item, { kind: "msg" }>[] {
  const arrived = new Set(snap.messages.map((m) => m.tempId));
  return items.filter((it) => it.kind === "msg").filter((it) => it.msg.status === "sending" && !arrived.has(it.msg.id));
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "searching":
      return { ...fresh, status: "searching" };
    case "matched":
      return { ...fresh, status: "chatting", partner: action.partner };
    case "partner_profile":
      return { ...state, partner: action.partner };
    case "resumed": {
      const { snap } = action;
      const items: Item[] = snap.messages.map((msg) => ({
        kind: "msg",
        key: msg.id,
        fresh: false,
        msg,
      }));
      if (snap.friend?.eligible) items.push({ kind: "friend", id: "friend-card" });
      if (!snap.ended) items.push(note("Reconnected. Your chat is still here."), ...unsent(state.items, snap));
      let endReason: EndReason | null = null;
      if (snap.ended) {
        const dropped = snap.ended.reason === "disconnected";
        if (snap.ended.byMe) endReason = dropped ? "connection" : "you";
        else endReason = dropped ? "stranger_disconnected" : "stranger";
        const n = endNote(endReason, whoOf(snap.partner ?? null));
        items.push(note(n.text, n.tone));
      }
      return {
        ...fresh,
        status: snap.ended ? "ended" : "chatting",
        endReason,
        items,
        seenUpTo: snap.seenUpTo,
        strangerAway: snap.partnerAway,
        friend: snap.friend ?? null,
        partner: snap.partner ?? null,
      };
    }
    case "reopened":
      return {
        ...state,
        status: "chatting",
        endReason: null,
        strangerAway: false,
        items: [...state.items, note(`${whoOf(state.partner)} is back.`)],
      };
    case "local_send":
      return {
        ...state,
        items: [...state.items, { kind: "msg", key: action.msg.id, fresh: true, msg: action.msg }],
      };
    case "message": {
      const { tempId, ...msg } = action.msg;
      if (msg.from === "stranger") {
        return {
          ...state,
          strangerTyping: false,
          items: [...state.items, { kind: "msg", key: msg.id, fresh: true, msg }],
        };
      }
      const sent: ChatMessage = { ...msg, status: "sent" };
      const i = tempId ? state.items.findIndex((it) => it.kind === "msg" && it.msg.id === tempId) : -1;
      if (i === -1)
        return {
          ...state,
          items: [...state.items, { kind: "msg", key: sent.id, fresh: true, msg: sent }],
        };
      const items = state.items.slice();
      items[i] = { ...(items[i] as Extract<Item, { kind: "msg" }>), msg: sent };
      return { ...state, items };
    }
    case "failed":
      return {
        ...state,
        items: mapMsg(state.items, action.tempId, (m) => ({
          ...m,
          status: "failed",
          failReason: action.reason,
        })),
      };
    case "unsent":
      return {
        ...state,
        items: state.items.map((it) => (it.kind === "msg" ? { ...it, msg: afterUnsend(it.msg, action.id) } : it)),
      };
    case "delete_failed":
      return {
        ...state,
        items: state.items.filter(
          (it) => !(it.kind === "msg" && it.msg.id === action.tempId && it.msg.status === "failed"),
        ),
      };
    case "reaction":
      return {
        ...state,
        items: mapMsg(state.items, action.messageId, (m) => ({
          ...m,
          reactions: action.reactions,
        })),
      };
    case "seen":
      return { ...state, seenUpTo: action.id };
    case "typing":
      return { ...state, strangerTyping: action.value };
    case "away":
      return {
        ...state,
        strangerAway: action.value,
        strangerTyping: action.value ? false : state.strangerTyping,
      };
    case "reconnecting":
      return { ...state, reconnecting: action.value };
    case "friend_state": {
      const card = state.items.find((it) => it.kind === "friend");
      const { friendId } = action.state;
      const before = state.friend;
      /** A request waiting for my answer, or for theirs. */
      const asksMe = (s: FriendState | null) => s?.them === "requested" && s.me === "none";
      const asksThem = (s: FriendState | null) => s?.me === "requested" && s.them === "none";
      // Something new to see (request sent / received / accepted): bring the card down to the latest messages.
      const news =
        (asksMe(action.state) && !asksMe(before)) ||
        (asksThem(action.state) && !asksThem(before)) ||
        (!!friendId && !before?.friendId);
      const items: Item[] =
        action.state.eligible && (!card || news)
          ? [...state.items.filter((it) => it !== card), { kind: "friend", id: "friend-card" }]
          : state.items;
      return { ...state, friend: action.state, items };
    }
    case "note":
      return {
        ...state,
        items: [...state.items, note(action.text, action.tone)],
      };
    case "ended": {
      if (state.status === "ended") return state;
      const n = endNote(action.reason, whoOf(state.partner));
      return {
        ...state,
        status: "ended",
        endReason: action.reason,
        strangerTyping: false,
        strangerAway: false,
        items: [...state.items, note(n.text, n.tone)],
      };
    }
  }
}

// Leaving is delayed a moment so React's dev-mode double mount doesn't end the chat.
let pendingLeave: ReturnType<typeof setTimeout> | null = null;

/** True when the browser itself loaded /chat (a reload), false when someone clicked their way here. */
function loadedHere(): boolean {
  const [nav] = performance.getEntriesByType("navigation");
  return !nav || new URL(nav.name).pathname === "/chat";
}

// ---------- page ----------

/**
 * Next keeps this page alive in the background after you leave it. A chat can't be picked up
 * again by then, so every visit starts with a fresh session.
 */
/** Photos in this chat come from the server's memory, over the socket. */
export default function ChatPageWithPhotos() {
  return (
    <ImageLoaderContext value={loadStrangerPhoto}>
      <ChatPage />
    </ImageLoaderContext>
  );
}

function ChatPage() {
  const [visit, setVisit] = useState(0);
  useLayoutEffect(() => () => setVisit((v) => v + 1), []);
  return (
    <PageTransition>
      <div className="page">
        <ChatSession key={visit} />
      </div>
    </PageTransition>
  );
}

function ChatSession() {
  const router = useRouter();
  const [state, dispatch] = useReducer(reducer, {
    ...fresh,
    status: "connecting",
  });
  const { status, endReason, items, seenUpTo, strangerTyping, strangerAway, reconnecting, friend, partner } = state;
  /** Both sides are connected. While either one is offline you can't type, send, reply or react. */
  const live = status === "chatting" && !reconnecting && !strangerAway;

  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<Quote | null>(null);
  /** The photo open full screen. */
  const [photo, setPhoto] = useState<ChatMessage | null>(null);
  /** My message that's about to be taken back, once they say yes. */
  const [unsending, setUnsending] = useState<ChatMessage | null>(null);
  const [active, setActive] = useState<{ id: string; bar: BarPlace } | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [confirmSkip, setConfirmSkip] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ id: string; count: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  /** iPhone: the page sits exactly above the keyboard, header included. */
  const pageRef = useRef<HTMLDivElement>(null);
  useFollowViewport(pageRef);
  const [sheet, setSheet] = useState<"report" | "block" | "friends" | "profile" | null>(null);
  /** Where to go if they confirm leaving: a page, or "back" for the browser's Back button. */
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const [reconnect, setReconnect] = useState<"idle" | "busy" | "gone">("idle");
  const [noticeOut, setNoticeOut] = useState(false);
  /** Still not connected after a few seconds: usually the server waking up, worth saying so. */
  const [slowConnect, setSlowConnect] = useState(false);

  const statusRef = useRef<Status>("connecting");
  const itemsRef = useRef<Item[]>([]);
  const lastSeenSent = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const typingSent = useRef(false);
  const unread = useRef(0);
  /** The tab's title without "(2)" in front. */
  const quietTitle = useRef("");
  const lastTypingPing = useRef(0);
  const strangerTypingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const skipTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const highlightTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  const partnerRef = useRef<Profile | null>(null);
  useEffect(() => {
    partnerRef.current = partner;
  }, [partner]);

  const flash = useCallback((text: string) => {
    setNotice(text);
    setNoticeOut(false);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(
      () => {
        setNoticeOut(true);
        noticeTimer.current = setTimeout(() => setNotice(null), 200);
      },
      Math.max(2300, text.length * 55),
    ); // longer text stays longer
  }, []);

  const resetLocal = useCallback(() => {
    setSaved(null);
    setReplyTo(null);
    setActive(null);
    setConfirmSkip(false);
    setReconnect("idle");
    lastSeenSent.current = null;
  }, []);

  /** Show the chat as the server has it, and send what got stuck while offline. */
  const showResumed = useCallback((snap: ResumeSnapshot) => {
    const waiting = snap.ended ? [] : unsent(itemsRef.current, snap);
    lastSeenSent.current = null;
    dispatch({ type: "resumed", snap });
    for (const { msg } of waiting) {
      const photo = msg.image && pendingPhotos.get(msg.id);
      if (photo)
        void emitPhoto(msg.id, photo, msg.replyTo?.id ?? null, () =>
          dispatch({ type: "failed", tempId: msg.id, reason: "no_answer" }),
        );
      else if (!msg.image)
        getSocket().emit("message", {
          text: msg.text,
          tempId: msg.id,
          replyTo: msg.replyTo?.id ?? null,
        });
    }
    // Bring back whatever was typed but not sent before a reload.
    if (!snap.ended) setDraft((d) => d || loadDraft());
  }, []);

  /** Tell the stranger we've read their latest message (only while this tab is visible). */
  const markSeen = useCallback(() => {
    if (statusRef.current !== "chatting" || document.visibilityState !== "visible") return;
    const last = itemsRef.current.findLast((it) => it.kind === "msg" && it.msg.from === "stranger");
    if (last?.kind === "msg" && last.msg.id !== lastSeenSent.current) {
      lastSeenSent.current = last.msg.id;
      getSocket().emit("seen", last.msg.id);
    }
  }, []);

  useEffect(() => {
    itemsRef.current = items;
    markSeen();
  }, [items, status, markSeen]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && unread.current) {
        unread.current = 0;
        document.title = quietTitle.current;
      }
    };
    const stopAudioWake = keepAudioUnlocked();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopAudioWake();
      document.removeEventListener("visibilitychange", onVisible);
      if (document.title.startsWith("(")) document.title = quietTitle.current;
    };
  }, []);

  useEffect(() => {
    document.addEventListener("visibilitychange", markSeen);
    window.addEventListener("focus", markSeen);
    return () => {
      document.removeEventListener("visibilitychange", markSeen);
      window.removeEventListener("focus", markSeen);
    };
  }, [markSeen]);

  // ---- socket wiring ----
  useEffect(() => {
    const socket = getSocket();
    if (pendingLeave) {
      clearTimeout(pendingLeave);
      pendingLeave = null;
    }

    const find = () => {
      sessionStorage.removeItem(TOKEN_KEY);
      saveDraft("");
      setDraft("");
      resetLocal();
      dispatch({ type: "searching" });
      socket.emit("find");
    };

    /** Runs on first load and after every reconnect. */
    const start = async () => {
      const current = statusRef.current;
      const token = sessionStorage.getItem(TOKEN_KEY);
      if (token) {
        let snap: ResumeSnapshot | null = null;
        try {
          snap = await socket.timeout(6000).emitWithAck("resume", token);
        } catch {
          snap = null;
        }
        // A finished chat comes back on reload, but "Find a stranger" should find someone new.
        if (snap?.ended && current === "connecting" && !loadedHere()) return find();
        if (snap) {
          showResumed(snap);
          return;
        }
        // Keep the token here: the Reconnect button needs it.
        if (current === "chatting") return dispatch({ type: "ended", reason: "connection" });
        sessionStorage.removeItem(TOKEN_KEY);
        if (current === "ended") return;
      }
      if (current === "connecting" || current === "searching") find();
    };

    const onConnect = async () => {
      await start();
      dispatch({ type: "reconnecting", value: false });
    };
    const onDisconnect = () => {
      setActive(null);
      dispatch({ type: "reconnecting", value: true });
    };
    const onWaiting = () => dispatch({ type: "searching" });
    const onMatched = ({ token, partner }: { token: string; partner?: Profile }) => {
      sessionStorage.setItem(TOKEN_KEY, token);
      saveDraft("");
      setDraft("");
      resetLocal();
      dispatch({ type: "matched", partner: partner ?? null });
      if (getPrefs().sound) playSound("match");
      notify(
        partner?.name
          ? `You're now chatting with ${partner.name}. Say hi!`
          : "You're now chatting with a stranger. Say hi!",
      );
    };
    const onMessage = (msg: Incoming) => {
      if (msg.tempId && msg.image) {
        renameImage(msg.tempId, msg.id);
        photoAnswered(msg.tempId);
      }
      dispatch({ type: "message", msg });
      if (msg.from === "stranger") {
        if (getPrefs().sound) playSound("message");
        notify(`${whoOf(partnerRef.current)}: ${msg.text.slice(0, 120)}`);
        if (document.visibilityState === "hidden") {
          if (!unread.current) quietTitle.current = document.title;
          unread.current += 1;
          document.title = `(${unread.current}) NGC Strangers`;
        }
      }
    };
    const onFailed = ({ tempId, reason }: { tempId: string; reason: string }) => {
      photoAnswered(tempId);
      dispatch({ type: "failed", tempId, reason });
      if (reason === "rate_limited") flash("Whoa, slow down a little!");
    };
    const onReaction = (p: { messageId: string; reactions: Reactions }) => dispatch({ type: "reaction", ...p });
    const onUnsent = ({ messageId }: { messageId: string }) => {
      dispatch({ type: "unsent", id: messageId });
      setActive((a) => (a?.id === messageId ? null : a));
      setPhoto((p) => (p?.id === messageId ? null : p));
      setReplyTo((r) => (r?.id === messageId ? null : r));
    };
    const onSeen = (id: string) => dispatch({ type: "seen", id });
    const onTyping = (value: boolean) => {
      clearTimeout(strangerTypingTimer.current);
      dispatch({ type: "typing", value });
      // Safety net in case the "stopped typing" signal never arrives.
      if (value) strangerTypingTimer.current = setTimeout(() => dispatch({ type: "typing", value: false }), 6000);
    };
    const onAway = () => {
      setActive(null);
      dispatch({ type: "away", value: true });
    };
    const onBack = () => dispatch({ type: "away", value: false });
    const onReturned = () => {
      dispatch({ type: "reopened" });
      if (getPrefs().sound) playSound("match");
      notify(`${partnerRef.current?.name || "The stranger"} is back.`);
    };
    const onPartnerLeft = ({ reason }: { reason: "left" | "disconnected" }) =>
      dispatch({
        type: "ended",
        reason: reason === "disconnected" ? "stranger_disconnected" : "stranger",
      });
    const onFriendState = (s: FriendState) => {
      dispatch({ type: "friend_state", state: s });
      if (s.friendId) {
        // Not for people who were friends already: being matched has just made that sound.
        if (s.eligible && getPrefs().sound) playSound("match");
        const name = partnerRef.current?.name;
        if (name) nameFriendIfUnnamed(s.friendId, name);
      } else if (s.them === "requested" && s.me === "none") {
        const who = partnerRef.current?.name;
        notify(`${who || "The stranger"} sent you a friend request.`);
        flash(`${who || "Stranger"} sent you a friend request`);
      }
    };
    const onFriendError = (text: string) => flash(text);
    const onTaken = () => {
      sessionStorage.removeItem(TOKEN_KEY);
      dispatch({ type: "ended", reason: "taken" });
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each handler types its own payload
    const handlers: Record<string, (...args: any[]) => void> = {
      connect: onConnect,
      disconnect: onDisconnect,
      waiting: onWaiting,
      matched: onMatched,
      message: onMessage,
      message_failed: onFailed,
      reaction: onReaction,
      unsent: onUnsent,
      seen: onSeen,
      typing: onTyping,
      partner_away: onAway,
      partner_back: onBack,
      partner_returned: onReturned,
      partner_left: onPartnerLeft,
      session_taken: onTaken,
      friend_state: onFriendState,
      friend_error: onFriendError,
      partner_profile: (partner: Profile) => dispatch({ type: "partner_profile", partner }),
      // Asked right before being paired, so nobody gets matched with a connection that's gone quiet.
      still_searching: (ack: unknown) => {
        if (typeof ack === "function") ack(statusRef.current === "searching" || statusRef.current === "connecting");
      },
    };
    for (const [ev, fn] of Object.entries(handlers)) socket.on(ev, fn);

    // Deferred so React's dev-mode double mount only starts once. If offline, onConnect starts instead.
    const startTimer = setTimeout(() => {
      if (socket.connected) start();
    }, 0);

    return () => {
      clearTimeout(startTimer);
      for (const [ev, fn] of Object.entries(handlers)) socket.off(ev, fn);
      clearTimeout(typingTimer.current);
      clearTimeout(strangerTypingTimer.current);
      clearTimeout(skipTimer.current);
      clearTimeout(noticeTimer.current);
      clearTimeout(highlightTimer.current);
      // Navigating away (not reloading): leave the chat.
      pendingLeave = setTimeout(() => {
        pendingLeave = null;
        socket.emit("cancel");
        socket.emit("leave", true);
        sessionStorage.removeItem(TOKEN_KEY);
        saveDraft("");
      }, 300);
    };
  }, [flash, resetLocal, showResumed]);

  // Keep the newest message in view, unless the user scrolled up to read.
  const itemCount = items.length;
  const { atBottom, glide } = useStickToBottom(scrollRef, itemCount);
  const countBefore = useRef(0);
  useEffect(() => {
    const fewer = itemCount < countBefore.current;
    countBefore.current = itemCount;
    if (fewer) return; // one was deleted: stay where they're reading
    const last = itemsRef.current.at(-1);
    if (atBottom.current || (last?.kind === "msg" && last.msg.from === "me")) glide();
  }, [itemCount, status, atBottom, glide]);

  useEffect(() => {
    if (live && !document.querySelector('[role="dialog"]')) inputRef.current?.focus({ preventScroll: true });
  }, [live]);

  // ---- actions ----
  const stopTyping = useCallback(() => {
    clearTimeout(typingTimer.current);
    if (typingSent.current) {
      typingSent.current = false;
      getSocket().emit("typing", false);
    }
  }, []);

  const findNew = useCallback(() => {
    sessionStorage.removeItem(TOKEN_KEY);
    saveDraft("");
    setDraft("");
    resetLocal();
    dispatch({ type: "searching" });
    getSocket().emit("find");
  }, [resetLocal]);

  const endChat = useCallback(() => {
    stopTyping();
    getSocket().emit("leave");
    setConfirmSkip(false);
    setReplyTo(null);
    setActive(null);
    dispatch({ type: "ended", reason: "you" });
  }, [stopTyping]);

  /** Navigating away ends a live chat, so ask first. */
  const guardNav = useCallback(
    (href: string) => {
      if (statusRef.current === "chatting") setLeaveTo(href);
      else router.push(href, navOptions(href));
    },
    [router],
  );

  useBackGuard(
    status === "chatting",
    leaveTo !== null,
    useCallback(() => {
      setMenuOpen(false);
      setSheet(null);
      setActive(null);
      setLeaveTo("back");
    }, []),
  );

  const confirmLeave = () => {
    const href = leaveTo;
    if (!href) return;
    endChat();
    sessionStorage.removeItem(TOKEN_KEY);
    if (href === "back") {
      // Opened straight from a link there's no earlier page of ours, so go home instead.
      const { navigation } = window as { navigation?: { canGoBack: boolean } };
      if (navigation?.canGoBack) history.back();
      else router.replace("/", navOptions("/"));
      return;
    }
    router.push(href, navOptions(href));
  };

  const onSkip = useCallback(() => {
    if (status === "searching" || status === "connecting") {
      router.push("/", navOptions("/"));
    } else if (status === "ended") {
      findNew();
    } else if (confirmSkip) {
      clearTimeout(skipTimer.current);
      endChat();
    } else {
      setConfirmSkip(true);
      clearTimeout(skipTimer.current);
      skipTimer.current = setTimeout(() => setConfirmSkip(false), 3000);
    }
  }, [status, confirmSkip, router, findNew, endChat]);

  // Esc: close menu/bar → cancel reply → skip / confirm / new chat
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      e.preventDefault();
      if (active) setActive(null);
      else if (replyTo) setReplyTo(null);
      else onSkip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSkip, active, replyTo]);

  const send = () => {
    const text = draft.trim();
    if (!text || !live) return;
    const tempId = newTempId();
    dispatch({
      type: "local_send",
      msg: {
        id: tempId,
        from: "me",
        text,
        at: Date.now(),
        status: "sending",
        replyTo,
        reactions: {},
      },
    });
    // If the connection dropped this very moment it stays "Sending…" and goes out once we're back (see showResumed).
    if (getSocket().connected) {
      getSocket().emit("message", {
        text,
        tempId,
        replyTo: replyTo?.id ?? null,
      });
    }
    setDraft("");
    saveDraft("");
    setReplyTo(null);
    stopTyping();
  };

  const onDraftChange = (value: string) => {
    setDraft(value);
    if (!live) return;
    saveDraft(value);
    if (!value.trim()) return stopTyping();
    // (Re)announce typing at most every 2s so the stranger's indicator stays on while we type.
    const now = Date.now();
    if (!typingSent.current || now - lastTypingPing.current > 2000) {
      typingSent.current = true;
      lastTypingPing.current = now;
      getSocket().emit("typing", true);
    }
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(stopTyping, 4000);
  };

  const openActions = (id: string, el: HTMLElement) => {
    if (!live) return;
    if (active?.id === id) return setActive(null);
    setActive({ id, bar: placeBar(el, scrollRef.current) });
  };

  /** Shrinks the photo here (under 200 KB) and sends it. The server only passes it on. */
  const sendPhoto = async (file: File) => {
    if (!live) return;
    let shrunk: Shrunk;
    try {
      shrunk = await shrinkImage(file);
    } catch {
      return flash("Couldn't use that photo. Try another one.");
    }
    const tempId = newTempId();
    const reply = replyTo;
    rememberImage(tempId, shrunk.blob);
    pendingPhotos.set(tempId, shrunk);
    dispatch({
      type: "local_send",
      msg: {
        id: tempId,
        from: "me",
        text: PHOTO_TEXT,
        at: Date.now(),
        status: "sending",
        replyTo: reply,
        reactions: {},
        image: { w: shrunk.w, h: shrunk.h },
      },
    });
    setReplyTo(null);
    if (getSocket().connected)
      void emitPhoto(tempId, shrunk, reply?.id ?? null, () =>
        dispatch({ type: "failed", tempId, reason: "no_answer" }),
      );
  };

  const react = (id: string, emoji: string) => {
    getSocket().emit("react", { messageId: id, emoji });
    setActive(null);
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

  const jumpTo = (id: string) => {
    document.getElementById(`msg-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightId(id);
    clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlightId(null), 1800);
  };

  const msgCount = items.filter((it) => it.kind === "msg").length;

  /** After block/report the server has ended the chat; reflect it here. */
  const afterModeration = (kind: "blocked" | "reported") => {
    stopTyping();
    setReplyTo(null);
    setActive(null);
    setSheet(null);
    if (status === "chatting") dispatch({ type: "ended", reason: kind });
    else dispatch({ type: "note", text: endNote(kind, who).text });
  };

  const blockStranger = async (): Promise<string | null> => {
    try {
      const res: SaveResult | { ok: true } = await getSocket().timeout(8000).emitWithAck("block");
      if (!res.ok) return "error" in res ? res.error : "Could not block.";
      afterModeration("blocked");
      return null;
    } catch {
      return "Could not reach the server. Try again.";
    }
  };

  const reportStranger = async (reason: string, details: string): Promise<string | null> => {
    try {
      const res: SaveResult | { ok: true } = await getSocket().timeout(8000).emitWithAck("report", { reason, details });
      if (!res.ok) return "error" in res ? res.error : "Could not send report.";
      afterModeration("reported");
      flash("Thanks. Your report was sent.");
      return null;
    } catch {
      return "Could not reach the server. Try again.";
    }
  };

  const reconnectChat = async () => {
    const token = sessionStorage.getItem(TOKEN_KEY);
    if (!token) return setReconnect("gone");
    setReconnect("busy");
    const socket = getSocket();
    reconnectNow();
    try {
      const res: { chat?: ResumeSnapshot | null; error?: "gone" | "away" } = await socket
        .timeout(8000)
        .emitWithAck("reconnect_chat", token);
      if (res.chat) {
        setReconnect("idle");
        showResumed(res.chat);
      } else if (res.error === "away") {
        setReconnect("idle");
        flash("They're offline right now. Try again in a moment.");
      } else {
        setReconnect("gone");
      }
    } catch {
      setReconnect("idle");
      flash("Still no connection. Check your internet.");
    }
  };

  const saveChat = async () => {
    if (saving || msgCount === 0) return;
    setSaving(true);
    try {
      const res: SaveResult = await getSocket().timeout(8000).emitWithAck("save");
      if (res.ok) {
        setSaved({ id: res.id, count: msgCount });
        flash("Chat saved!");
      } else {
        flash(res.error);
      }
    } catch {
      flash("Could not reach the server. Try again.");
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (status !== "connecting") return;
    const t = setTimeout(() => setSlowConnect(true), 3000);
    return () => clearTimeout(t);
  }, [status]);

  // ---- derived ----
  const seenIndex = seenUpTo ? items.findIndex((it) => it.kind === "msg" && it.msg.id === seenUpTo) : -1;
  const lastMineIndex = items.findLastIndex(
    (it) => it.kind === "msg" && it.msg.from === "me" && it.msg.status !== "failed" && !it.msg.unsent,
  );
  const receiptFor = (i: number): string | null => {
    if (i !== lastMineIndex) return null;
    const it = items[i];
    if (it.kind !== "msg") return null;
    if (it.msg.status === "sending") return "Sending…";
    return i <= seenIndex ? "Seen" : "Sent";
  };

  const isSaved = saved !== null && saved.count === msgCount;
  const canSave = (status === "chatting" || status === "ended") && msgCount > 0;
  const canModerate =
    status === "chatting" || (status === "ended" && endReason !== "taken" && endReason !== "connection");

  const friendNames = useFriendNames();
  /** What I call them, when we're friends. */
  const friendName = friend?.friendId ? friendNames[friend.friendId] : undefined;
  const who = friendName || whoOf(partner);
  const gender = genderLabel(partner?.gender ?? null);
  const chattingWith = `Chatting with ${friendName || partner?.name || (friend?.friendId ? "a friend" : "a stranger")}${gender ? ` · ${gender}` : ""}`;
  // Once the chat has ended, the card below shows the connection state (its Reconnect button): not twice.
  const title =
    reconnecting && status !== "ended"
      ? "Reconnecting…"
      : // Connecting is usually over in a blink: the same words as searching, so nothing flickers.
        status === "connecting" || status === "searching"
        ? "Looking for a stranger…"
        : status === "ended"
          ? endReason === "you"
            ? "You left"
            : endReason === "stranger" || endReason === "stranger_disconnected"
              ? `${who} left`
              : endReason === "blocked"
                ? `${who} blocked`
                : endReason === "reported"
                  ? `${who} reported`
                  : "Chat ended"
          : strangerAway
            ? `${who} is reconnecting…`
            : strangerTyping
              ? `${who} is typing…`
              : chattingWith;

  const canReconnect = status === "ended" && endReason === "connection" && reconnect !== "gone";
  /** Tapped Reconnect, or the connection itself is still coming back: one spinner, in the button. */
  const reconnectBusy = reconnect === "busy" || reconnecting;
  const gradient = "bg-linear-to-r from-violet-600 to-fuchsia-600 text-white";

  // Hidden while a request is pending or when they're already friends. After a "No thanks" they can ask again.
  const requestPending = friend?.me === "requested" && friend.them !== "declined";
  const canAskFriend = status === "chatting" && !friend?.friendId && !requestPending;
  const friendAction = !canAskFriend ? null : friend?.them === "requested" ? "accept" : "send";

  const skipLabel =
    status === "searching" || status === "connecting"
      ? "Cancel"
      : status === "ended"
        ? "Next"
        : confirmSkip
          ? "Sure?"
          : "Skip";

  return (
    <div
      ref={pageRef}
      className="flex h-dvh flex-col bg-[radial-gradient(var(--dot)_1px,transparent_1px)] bg-size-[22px_22px]"
    >
      <ChatHeader
        title={title}
        partner={partner}
        isFriend={!!friend?.friendId}
        menuOpen={menuOpen}
        onMenuOpen={setMenuOpen}
        canEnd={status === "chatting"}
        canModerate={canModerate}
        canSave={canSave}
        saving={saving}
        savedId={saved?.id ?? null}
        isSaved={isSaved}
        onEnd={endChat}
        onReport={() => setSheet("report")}
        onFriends={() => setSheet("friends")}
        onProfile={() => setSheet("profile")}
        onBlock={() => setSheet("block")}
        onSave={saveChat}
        friendAction={friendAction}
        onFriendRequest={() => getSocket().emit("friend_respond", true)}
        onNotice={flash}
        onNavigate={guardNav}
      />
      {unsending && (
        <UnsendSheet
          onClose={() => setUnsending(null)}
          onUnsend={() => getSocket().timeout(8000).emitWithAck("unsend", unsending.id)}
        />
      )}
      {sheet === "friends" && <FriendsSheet onClose={() => setSheet(null)} onNavigate={guardNav} />}
      {leaveTo && (
        <Sheet onClose={() => setLeaveTo(null)} label="Leave this chat?">
          {(close) => (
            <>
              <h2 className="text-lg font-semibold">Leave this chat?</h2>
              <p className="mt-1 text-[15px] text-muted">
                You&apos;ll be disconnected from the stranger and the chat will end.
                {canSave && !isSaved ? " Save it first from the menu if you want to keep it." : ""}
              </p>
              <div className="mt-5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={close}
                  className="rounded-2xl bg-surface-2 py-3 font-semibold transition hover:bg-surface-3"
                >
                  Stay
                </button>
                <button
                  type="button"
                  onClick={confirmLeave}
                  className="rounded-2xl bg-rose-600 py-3 font-semibold text-white transition hover:bg-rose-500"
                >
                  Leave chat
                </button>
              </div>
            </>
          )}
        </Sheet>
      )}
      {sheet === "report" && <ReportSheet onClose={() => setSheet(null)} onSubmit={reportStranger} />}
      {sheet === "block" && <BlockSheet onClose={() => setSheet(null)} onConfirm={blockStranger} />}
      {sheet === "profile" && <ProfileSheet onClose={() => setSheet(null)} />}
      {photo && (
        <PhotoViewer
          msg={photo}
          onClose={() => setPhoto(null)}
          onReact={live && photo.status !== "sending" && photo.status !== "failed" ? react : undefined}
          onReply={live && photo.status !== "sending" && photo.status !== "failed" ? startReply : undefined}
          onUnsend={live && photo.status !== "sending" && photo.status !== "failed" ? askUnsend : undefined}
        />
      )}

      <main ref={scrollRef} className="flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 pt-5 pb-1">
          {status === "searching" || status === "connecting" ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center [animation:fade-up_300ms_ease-out]">
              <SearchingArt />
              <div>
                <p className="text-lg font-medium">Looking for a stranger…</p>
                <p key={String(slowConnect)} className="mt-1 text-sm text-muted [animation:fade-in_300ms_ease-out]">
                  {status === "connecting" && slowConnect
                    ? "Waking the server up, this can take a little while."
                    : "Hang tight, this usually takes a few seconds."}
                </p>
              </div>
            </div>
          ) : (
            <>
              <SystemNote>
                {friend?.friendId && !friend.eligible
                  ? "You're already friends! You can turn this off in Customize."
                  : "You are now chatting with a stranger. Say hi!"}
              </SystemNote>
              {items.map((it, i) => {
                if (it.kind === "friend") {
                  return friend ? (
                    <div key={it.id} className="mt-3">
                      <FriendPrompt
                        state={friend}
                        onRespond={(yes) => getSocket().emit("friend_respond", yes)}
                        onOpenFriends={() => setSheet("friends")}
                      />
                    </div>
                  ) : null;
                }
                if (it.kind === "note") {
                  return (
                    <div key={it.id} className="mt-3">
                      <SystemNote tone={it.tone}>{it.text}</SystemNote>
                    </div>
                  );
                }
                const receipt = receiptFor(i);
                const prev = items[i - 1];
                // Consecutive messages from the same side form a group: tighter spacing, joined corners.
                const groupFirst = !(prev?.kind === "msg" && prev.msg.from === it.msg.from && !receiptFor(i - 1));
                return (
                  <div key={it.key} className={groupFirst ? "mt-3" : "mt-0.5"}>
                    <MessageRow
                      msg={it.msg}
                      groupFirst={groupFirst}
                      animate={it.fresh}
                      interactive={live}
                      active={active?.id === it.msg.id}
                      bar={active?.id === it.msg.id ? active.bar : undefined}
                      highlighted={highlightId === it.msg.id}
                      onOpenActions={openActions}
                      onReact={react}
                      onReply={startReply}
                      onUnsend={askUnsend}
                      onJumpTo={jumpTo}
                      onOpenPhoto={setPhoto}
                    />
                    {it.msg.status === "failed" && (
                      <NotSent
                        reason={it.msg.failReason}
                        onDelete={() => dispatch({ type: "delete_failed", tempId: it.msg.id })}
                      />
                    )}
                    {receipt && (
                      <p
                        key={receipt}
                        className={`mt-1 pr-2 text-right text-xs font-semibold [animation:fade-in_250ms_ease-out] ${
                          receipt === "Seen" ? "text-accent-fg" : "text-subtle"
                        }`}
                      >
                        {receipt}
                      </p>
                    )}
                  </div>
                );
              })}
              {status === "chatting" && strangerAway && !reconnecting && (
                <div className="mt-3">
                  <AwayNotice />
                </div>
              )}

              {status === "ended" && (
                <div className="mx-auto mt-5 w-full max-w-sm rounded-[28px] border border-line bg-surface/90 p-5 text-center shadow-xl shadow-black/20 [animation:fade-up_320ms_cubic-bezier(0.2,0.8,0.2,1)]">
                  <p className="text-lg font-semibold">
                    {canReconnect
                      ? "Connection lost"
                      : reconnect === "gone"
                        ? "The stranger has left. Talk to someone new?"
                        : "Chat over. Talk to someone new?"}
                  </p>
                  {canReconnect && (
                    <button
                      onClick={reconnectChat}
                      disabled={reconnectBusy}
                      className={`mt-4 flex w-full items-center justify-center gap-2 rounded-2xl py-3 font-semibold transition hover:brightness-110 disabled:opacity-70 ${gradient}`}
                    >
                      <RefreshIcon className={`size-5 ${reconnectBusy ? "animate-spin" : ""}`} />
                      {reconnectBusy ? "Reconnecting…" : "Reconnect"}
                    </button>
                  )}
                  <div className={`grid grid-cols-2 gap-2 ${canReconnect ? "mt-2" : "mt-4"}`}>
                    <button
                      onClick={() => router.push("/", navOptions("/"))}
                      className="rounded-2xl bg-surface-2 py-3 font-semibold text-fg transition hover:bg-surface-3"
                    >
                      Home
                    </button>
                    <button
                      onClick={findNew}
                      className={`rounded-2xl py-3 font-semibold transition ${
                        canReconnect ? "bg-surface-2 text-fg hover:bg-surface-3" : `${gradient} hover:brightness-110`
                      }`}
                    >
                      New chat
                    </button>
                  </div>
                  {canSave &&
                    (isSaved ? (
                      <button
                        onClick={() => guardNav(`/saved/${saved.id}`)}
                        className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500/10 py-3 font-semibold text-ok-fg transition hover:bg-emerald-500/15"
                      >
                        <BookmarkIcon /> Saved. View chat
                      </button>
                    ) : (
                      <button
                        onClick={saveChat}
                        disabled={saving}
                        className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl bg-surface-2/70 py-3 font-semibold text-fg transition hover:bg-surface-2 disabled:opacity-50"
                      >
                        <BookmarkIcon /> {saving ? "Saving…" : "Save chat"}
                      </button>
                    ))}
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {active && <ActionsBackdrop messageId={active.id} scrollRef={scrollRef} onClose={() => setActive(null)} />}

      {/* On the body and above sheets (z-60), so an open menu never covers it */}
      {notice &&
        createPortal(
          <div className="pointer-events-none fixed inset-x-0 top-24 z-[70] flex justify-center px-4">
            <p
              key={notice}
              className={`rounded-3xl border border-line-strong bg-surface-2 px-4 py-2 text-center text-sm font-medium text-fg shadow-lg transition duration-200 [animation:fade-up_220ms_ease-out] ${
                noticeOut ? "translate-y-1 opacity-0" : ""
              }`}
            >
              {notice}
            </p>
          </div>,
          document.body,
        )}

      <Composer
        ref={inputRef}
        draft={draft}
        onDraftChange={onDraftChange}
        onSend={send}
        enabled={live}
        placeholder={
          live
            ? "Type a message"
            : status === "ended"
              ? "Chat ended"
              : status !== "chatting"
                ? "Waiting for a stranger…"
                : reconnecting
                  ? "You're offline"
                  : `${who} is offline`
        }
        replyTo={replyTo}
        onCancelReply={() => setReplyTo(null)}
        onShowReply={jumpTo}
        typingName={status === "chatting" && strangerTyping && live ? who : null}
        skipLabel={skipLabel}
        skipTone={confirmSkip ? "danger" : status === "ended" ? "primary" : "default"}
        onSkip={onSkip}
        onPickImage={sendPhoto}
      />
    </div>
  );
}
