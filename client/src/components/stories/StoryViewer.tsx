"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BackIcon,
  CloseIcon,
  DotsIcon,
  EyeIcon,
  EyeOffIcon,
  FlagIcon,
  MuteIcon,
  NextIcon,
  PersonPlusIcon,
  PlayIcon,
  SpeakerIcon,
  TrashIcon,
} from "@/components/chat/Icons";
import { ReportSheet } from "@/components/chat/SafetySheets";
import { menuRow } from "@/components/MenuPopover";
import { Sheet } from "@/components/Sheet";
import { timeAgo } from "@/lib/format";
import { friendName, useFriendNames } from "@/lib/friends";
import { genderLabel } from "@/lib/profile";
import {
  ME,
  type StoryPerson,
  askFriend,
  deleteStory,
  hidePerson,
  reactToStory,
  reportStory,
  setStoryAudience,
  useStories,
  watchStory,
} from "@/lib/stories";
import { useBackToClose } from "@/lib/useBackToClose";
import { useScrollLock } from "@/lib/useScrollLock";
import { AUDIENCES } from "./audience";
import { DeleteStorySheet } from "./DeleteStorySheet";
import { StoryActions, floatEmoji } from "./StoryActions";
import { StoryPanel } from "./StoryPanel";

const SLIDE_MS = 300;
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
/** A touch shorter than this is a tap; longer holds the story still. */
const TAP_MS = 250;
const FLICK = 0.45; // px per ms
const CLOSE_PX = 120;
/** A pause this long between turns of the wheel makes the next turn a new one. */
const WHEEL_PAUSE_MS = 120;
/** People left before more are fetched. */
const LOAD_AHEAD = 4;

/** Kept while the app is open: sound is on until it's turned off, or the browser doesn't allow it. */
let soundOn = true;

const tileOf = (id: string) => {
  const r = document.querySelector(`[data-story-tile="${CSS.escape(id)}"]`)?.getBoundingClientRect();
  return r && r.width && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight ? r : null;
};

/** How far a friend request from me is, as said under "Add friend". */
const ASKED = {
  no: "They get a request and can say yes.",
  busy: "Sending…",
  asked: "You're friends once they accept.",
  friends: "They're in your friends list.",
  failed: "That didn't work. Check your connection and try again.",
  limit: "That's a lot of requests for one day. Try again tomorrow.",
};

/** The transform that puts the full-size card over its little round picture. */
function overTile(card: HTMLElement, tile: DOMRect) {
  const w = card.offsetWidth;
  const h = card.offsetHeight;
  const left = (innerWidth - w) / 2;
  const top = (innerHeight - h) / 2;
  const x = tile.left + tile.width / 2 - (left + w / 2);
  const y = tile.top + tile.height / 2 - (top + h / 2);
  return `translate3d(${x}px, ${y}px, 0) scale(${tile.width / w}, ${tile.height / h})`;
}

/**
 * Stories, full screen. Tap right or left for the next or last one, hold to pause, swipe sideways for the next person,
 * pull down to close. It grows out of the picture that was tapped and goes back into it. Fingers move things directly
 * (no React in between), so it keeps up on slow phones.
 */
export function StoryViewer({
  people: all,
  start,
  startOf,
  loadMore,
  onPerson,
  onClose,
}: {
  /** In the order they had when it was opened. More may be added at the end, nothing else changes while watching. */
  people: StoryPerson[];
  start: number;
  /** Which story to begin with (the first one not seen yet). Asked once for each person. */
  startOf: (p: StoryPerson) => number;
  /** Gets more people, if there are any. Answers whether some were added. */
  loadMore?: () => Promise<boolean>;
  /** The person now on screen. */
  onPerson?: (id: string) => void;
  onClose: () => void;
}) {
  const [gone, setGone] = useState<string[]>([]);
  const people = useMemo(
    () =>
      all
        .map((p) => ({ ...p, stories: p.stories.filter((s) => !gone.includes(s.id)) }))
        .filter((p) => p.stories.length),
    [all, gone],
  );
  const [index, setIndex] = useState(start);
  const [at, setAt] = useState<Record<string, number>>({});
  const added = all.filter((p) => !(p.id in at));
  if (added.length) setAt({ ...at, ...Object.fromEntries(added.map((p) => [p.id, startOf(p)])) });
  const [held, setHeld] = useState(false);
  const [quiet, setQuiet] = useState(false); // held long enough to hide the names and buttons
  const [away, setAway] = useState(false); // the tab is in the background
  const [sheet, setSheet] = useState<"menu" | "report" | "delete" | null>(null);
  const [sound, setSound] = useState(soundOn);
  const [problem, setProblem] = useState<string | null>(null);
  const names = useFriendNames();
  const live = useStories();

  const now = Math.min(index, people.length - 1);
  const person = people[now] as StoryPerson | undefined;
  const place = (p: StoryPerson) => Math.min(at[p.id] ?? 0, p.stories.length - 1);
  const story = person?.stories[place(person)];
  const mine = person?.id === ME;
  const mineNow = live?.mine.find((s) => s.id === story?.id);
  const audience = mineNow?.audience ?? story?.audience;
  const views = mineNow?.views ?? story?.views ?? 0;
  const counts = Object.entries(mineNow?.reactions ?? story?.reactions ?? {}).sort(([, a], [, b]) => b - a);
  /** What I chose since opening this, by story. */
  const [chosen, setChosen] = useState<Record<string, string | null>>({});
  const reaction = story ? (story.id in chosen ? chosen[story.id] : (story.myReaction ?? null)) : null;
  const [typing, setTyping] = useState(false);
  const [paused, setPaused] = useState<string | null>(null); // the story a click or the space bar stopped
  const [asked, setAsked] = useState<Record<string, keyof typeof ASKED>>({});
  const [again, setAgain] = useState(0); // goes up to play the same story from the start
  const nameOf = (p: StoryPerson) =>
    p.id === ME
      ? "Your story"
      : p.friend
        ? friendName(names[p.friend.friendId], { since: p.friend.since, name: p.name })
        : p.name || "Stranger";

  const root = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);
  const floating = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  const personId = useRef(person?.id);
  useEffect(() => {
    if (person) personId.current = person.id;
  }, [person]);
  const shownId = person?.id;
  useEffect(() => {
    if (shownId) onPerson?.(shownId);
  }, [shownId, onPerson]);
  // Ahead of time, so the next person is always there.
  useEffect(() => {
    if (now >= people.length - LOAD_AHEAD) void loadMore?.();
  }, [now, people.length, loadMore]);

  // ---------- reactions, live ----------

  const storyId = story?.id;
  useEffect(() => {
    if (storyId) return watchStory(storyId, (emoji) => floatEmoji(floating.current, emoji));
  }, [storyId]);

  const react = async (emoji: string) => {
    if (!story) return;
    const { id } = story;
    const next = reaction === emoji ? null : emoji; // the same one again takes it back
    setProblem(null);
    setChosen((c) => ({ ...c, [id]: next }));
    if (next) {
      navigator.vibrate?.(10);
      floatEmoji(floating.current, next);
    }
    if (await reactToStory(id, next)) return;
    setChosen((c) => (c[id] === next ? { ...c, [id]: reaction } : c));
    setProblem("That didn't work. Check your connection and try again.");
  };

  const ask = async () => {
    if (!person || !story) return;
    const { id } = person;
    const say = (now: keyof typeof ASKED) => setAsked((a) => ({ ...a, [id]: now }));
    say("busy");
    try {
      say(await askFriend(person, story.id));
    } catch (err) {
      say(String(err).includes("429") ? "limit" : "failed");
    }
  };

  // Writing a reply: the story keeps its size, and the field sits right above the keyboard.
  useEffect(() => {
    const el = card.current;
    const foot = footer.current;
    const view = window.visualViewport;
    if (!typing || !el || !foot || !view) return;
    el.style.height = `${el.offsetHeight}px`;
    const lift = () => {
      const hidden = el.getBoundingClientRect().bottom - (view.offsetTop + view.height);
      foot.style.transform = `translate3d(0, ${-Math.max(hidden, 0)}px, 0)`;
    };
    lift();
    view.addEventListener("resize", lift);
    view.addEventListener("scroll", lift);
    return () => {
      view.removeEventListener("resize", lift);
      view.removeEventListener("scroll", lift);
      foot.style.transform = "";
      // The keyboard takes a moment to go; until then the page may still be short.
      setTimeout(() => {
        if (!(document.activeElement instanceof HTMLInputElement)) el.style.height = "";
      }, 400);
    };
  }, [typing]);

  // ---------- opening and closing ----------

  useScrollLock();
  // Keys go to the viewer from the start, not to the picture that was clicked behind it.
  useLayoutEffect(() => {
    const before = document.activeElement;
    root.current!.focus({ preventScroll: true });
    return () => {
      // Not to a text field: that could bring up the keyboard.
      if (before instanceof HTMLButtonElement) before.focus({ preventScroll: true });
    };
  }, []);
  useLayoutEffect(() => {
    const el = card.current!;
    const tile = personId.current && tileOf(personId.current);
    const from = tile ? { transform: overTile(el, tile), borderRadius: "50%" } : { transform: "scale(0.92)" };
    const ms = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 280;
    el.animate([{ ...from, opacity: 0.3 }, { transform: "none", opacity: 1 }], { duration: ms, easing: EASE });
    backdrop.current!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms });
  }, []);

  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    setHeld(true);
    const el = card.current!;
    const tile = personId.current && tileOf(personId.current);
    const ms = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 240;
    const to = tile
      ? { transform: overTile(el, tile), borderRadius: "50%", opacity: 0.2 }
      : { transform: "translate3d(0, 60%, 0) scale(0.8)", opacity: 0 };
    const out = el.animate([{ transform: el.style.transform || "none" }, to], { duration: ms, easing: EASE, fill: "forwards" });
    backdrop.current!.animate([{ opacity: 0 }], { duration: ms, fill: "forwards" });
    out.onfinish = onClose;
  }, [onClose]);
  const dropBackStep = useBackToClose(leave);
  const close = useCallback(() => {
    leave();
    dropBackStep();
  }, [leave, dropBackStep]);

  // ---------- moving between stories and people ----------

  const slideTo = (i: number, animate = true) => {
    const { style } = track.current!;
    style.transition = animate ? `transform ${SLIDE_MS}ms ${EASE}` : "none";
    style.transform = `translate3d(${-100 * i}%, 0, 0)`;
  };
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (now < 0) return;
    slideTo(now, placed.current);
    placed.current = true;
  }, [now]);
  /** Takes stories out and shows what comes next, or closes if that was the end. */
  const remove = (ids: string[]) => {
    const left = people.filter((p) => p.stories.some((s) => !ids.includes(s.id)));
    if (now < left.length) setGone((g) => [...g, ...ids]);
    else close();
  };

  /** After the last person: more may still be on the way. */
  const pastEnd = async () => {
    const from = now;
    if (await loadMore?.()) setIndex((i) => (i === from ? from + 1 : i));
    else close();
  };

  const go = (step: 1 | -1) => {
    if (!person || leaving.current) return;
    setProblem(null);
    const next = place(person) + step;
    if (next >= 0 && next < person.stories.length) return setAt({ ...at, [person.id]: next });
    const i = now + step;
    if (i >= people.length) return void pastEnd();
    if (i >= 0) setIndex(i);
    else setAgain((n) => n + 1); // nothing before this one
  };

  const stopped = !!story && paused === story.id;
  const toggle = () => story && setPaused(stopped ? null : story.id);

  const latest = useRef({ go, sheet, toggle });
  useEffect(() => {
    latest.current = { go, sheet, toggle };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (latest.current.sheet) return; // the open sheet handles its own keys
      if (e.target instanceof HTMLInputElement) {
        if (e.key === "Escape") e.target.blur();
        return;
      }
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") latest.current.go(1);
      else if (e.key === "ArrowLeft") latest.current.go(-1);
      else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        latest.current.toggle();
      }
    };
    const onVisible = () => setAway(document.visibilityState !== "visible");
    window.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [close]);

  // ---------- fingers ----------

  const touch = useRef<{
    id: number;
    x: number;
    y: number;
    t: number;
    axis: "x" | "y" | null;
    samples: { x: number; y: number; t: number }[];
    quiet: ReturnType<typeof setTimeout>;
  } | null>(null);

  const onPointerDown = (e: React.PointerEvent) => {
    if (leaving.current || touch.current || !e.isPrimary || e.button !== 0) return;
    // Writing a reply: a tap beside it only puts the keyboard away.
    if (typing) return (document.activeElement as HTMLElement | null)?.blur();
    const { clientX: x, clientY: y, timeStamp: t } = e;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    touch.current = {
      id: e.pointerId,
      x,
      y,
      t,
      axis: null,
      samples: [{ x, y, t }],
      quiet: setTimeout(() => setQuiet(true), TAP_MS),
    };
    setHeld(true);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = touch.current;
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.axis) {
      if (Math.hypot(dx, dy) < 8) return;
      d.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      clearTimeout(d.quiet);
    }
    d.samples = [...d.samples, { x: e.clientX, y: e.clientY, t: e.timeStamp }].filter((s) => e.timeStamp - s.t <= 100);
    if (d.axis === "x") {
      // Nobody on that side: it only stretches a little.
      const end = (dx > 0 && now === 0) || (dx < 0 && now === people.length - 1);
      const { style } = track.current!;
      style.transition = "none";
      style.transform = `translate3d(calc(${-100 * now}% + ${end ? dx / 3 : dx}px), 0, 0)`;
    } else {
      const down = Math.max(dy, 0);
      const part = Math.min(down / 600, 1);
      const { style } = card.current!;
      style.transition = "none";
      style.transform = `translate3d(0, ${down}px, 0) scale(${1 - part * 0.25})`;
      style.borderRadius = `${Math.min(down / 4, 28)}px`;
      backdrop.current!.style.opacity = String(1 - part);
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = touch.current;
    if (!d || e.pointerId !== d.id) return;
    touch.current = null;
    clearTimeout(d.quiet);
    setQuiet(false);
    const cancelled = e.type === "pointercancel";
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    const [first] = d.samples;
    const dt = Math.max(e.timeStamp - first.t, 1);

    if (d.axis === "y") {
      if (!cancelled && (dy > CLOSE_PX || (dy > 30 && (e.clientY - first.y) / dt > FLICK))) return close();
      const { style } = card.current!;
      style.transition = `transform 260ms ${EASE}, border-radius 260ms ${EASE}`;
      style.transform = "";
      style.borderRadius = "";
      backdrop.current!.style.opacity = "";
    } else if (d.axis === "x") {
      const flick = (e.clientX - first.x) / dt;
      const far = Math.abs(dx) > card.current!.offsetWidth * 0.3;
      const step = cancelled ? 0 : far || (Math.abs(flick) > FLICK && flick * dx > 0) ? -Math.sign(dx) : 0;
      const to = now + step;
      if (step && to >= 0 && to < people.length) setIndex(to);
      else slideTo(now);
      if (to >= people.length) void pastEnd();
    } else if (cancelled || e.timeStamp - d.t >= TAP_MS) {
      // Held, and now let go.
    } else if (e.pointerType === "mouse" && matchMedia("(min-width: 640px)").matches) {
      toggle(); // a computer: the arrows beside the story are for moving
    } else {
      const r = card.current!.getBoundingClientRect();
      go(e.clientX - r.left < r.width * 0.32 ? -1 : 1);
    }
    setHeld(false);
  };

  // ---------- what can be done with a story ----------

  /** Runs something on the server; says so if it didn't work. */
  const attempt = async (fn: () => Promise<void>) => {
    try {
      setProblem(null);
      await fn();
      return true;
    } catch {
      setProblem("That didn't work. Check your connection and try again.");
      return false;
    }
  };

  const askedNow = (person && asked[person.id]) ?? (person?.asked ? "asked" : "no");
  const turnedAt = useRef(0);
  /** A mouse wheel goes to the next or last story: one for each turn, however long a trackpad keeps rolling. */
  const onWheel = (e: React.WheelEvent) => {
    const { timeStamp: t } = e;
    const same = t - turnedAt.current < WHEEL_PAUSE_MS;
    turnedAt.current = t;
    const way = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (same || sheet || typing || e.ctrlKey || !way) return;
    go(way > 0 ? 1 : -1);
  };

  const toggleSound = () => {
    soundOn = !sound;
    setSound(soundOn);
  };
  const button =
    "flex size-10 shrink-0 items-center justify-center rounded-full text-white transition active:scale-90 active:bg-white/15";
  const keep = { onPointerDown: (e: React.PointerEvent) => e.stopPropagation() };
  const playing = !held && !away && !sheet && !typing && !stopped;

  return createPortal(
    <div
      ref={root}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Stories"
      onWheel={onWheel}
      className="fixed inset-0 z-[55] text-white outline-none select-none"
    >
      <div ref={backdrop} className="absolute inset-0 bg-black" onClick={close} />
      <div className="pointer-events-none absolute inset-0 flex items-start justify-center gap-4 sm:items-center">
        <button type="button" aria-label="Previous" onClick={() => go(-1)} className={`${button} pointer-events-auto hidden bg-white/10 sm:flex`}>
          <BackIcon />
        </button>
        <div
          ref={card}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onContextMenu={(e) => e.preventDefault()}
          className="pointer-events-auto relative h-dvh w-full shrink-0 touch-none overflow-hidden bg-neutral-950 will-change-transform sm:h-[calc(100dvh-2rem)] sm:w-[calc((100dvh-2rem)*9/16)] sm:shrink sm:rounded-3xl"
        >
          <div ref={track} className="absolute inset-0 will-change-transform">
            {people.map((p, i) => {
              if (Math.abs(i - now) > 1) return null;
              const s = p.stories[place(p)];
              const gender = p.friend ? null : genderLabel(p.gender);
              return (
                <section
                  key={p.id}
                  aria-label={nameOf(p)}
                  aria-hidden={i !== now}
                  className="absolute inset-0 overflow-hidden bg-neutral-950"
                  style={{ transform: `translate3d(${100 * i}%, 0, 0)` }}
                >
                  <StoryPanel
                    stories={p.stories}
                    at={place(p)}
                    active={i === now}
                    again={again}
                    playing={playing}
                    sound={sound}
                    onSoundBlocked={() => setSound(false)}
                    onDone={() => go(1)}
                    hideChrome={quiet}
                  >
                    <div className="mt-2 flex items-center gap-1">
                      <p className="flex min-w-0 flex-1 items-baseline gap-2 px-1 text-[15px] [text-shadow:0_1px_3px_rgb(0_0_0/0.5)]">
                        <span className="truncate font-semibold">{nameOf(p)}</span>
                        <span className="shrink-0 text-[13px] text-white/75">
                          {[gender, timeAgo(s.at)].filter(Boolean).join(" · ")}
                        </span>
                      </p>
                      {s.kind === "video" && (
                        <button type="button" {...keep} onClick={toggleSound} aria-label={sound ? "Turn sound off" : "Turn sound on"} className={button}>
                          {sound ? <SpeakerIcon /> : <MuteIcon />}
                        </button>
                      )}
                      <button type="button" {...keep} onClick={() => setSheet("menu")} aria-label="Story options" className={button}>
                        <DotsIcon />
                      </button>
                      <button type="button" {...keep} onClick={close} aria-label="Close" className={button}>
                        <CloseIcon className="size-5" />
                      </button>
                    </div>
                  </StoryPanel>
                </section>
              );
            })}
          </div>
          {stopped && (
            <span
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-1/2 -mt-9 -ml-9 flex size-18 items-center justify-center rounded-full bg-black/50 [animation:pop_200ms_ease-out]"
            >
              <PlayIcon className="size-9" />
            </span>
          )}
          <div ref={floating} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden" />
          {story && (
            <div
              ref={footer}
              {...keep}
              className={`pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 bg-linear-to-t from-black/60 to-transparent p-4 pt-10 transition-[opacity,transform] duration-200 ${quiet ? "opacity-0" : ""}`}
              style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
            >
              {problem && <p role="alert" className="rounded-full bg-black/70 px-4 py-2 text-sm">{problem}</p>}
              {!mine && person && (
                <StoryActions
                  key={story.id}
                  storyId={story.id}
                  name={nameOf(person)}
                  friendId={person.friend?.friendId ?? null}
                  reaction={reaction}
                  onReact={(emoji) => void react(emoji)}
                  onTyping={setTyping}
                />
              )}
              {mine && counts.length > 0 && (
                <p aria-label="Reactions" className="flex flex-wrap justify-center gap-1.5">
                  {counts.map(([emoji, n]) => (
                    <span
                      key={`${emoji}${n}`} // pops again whenever the number changes
                      className="rounded-full bg-black/50 px-3 py-1.5 text-[15px] font-semibold tabular-nums [animation:pop_260ms_ease-out]"
                    >
                      {emoji} {n}
                    </span>
                  ))}
                </p>
              )}
              {mine && audience && (
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <p
                    aria-label={`${views} ${views === 1 ? "view" : "views"}`}
                    className="flex items-center gap-1.5 rounded-full bg-black/50 px-3.5 py-2.5 tabular-nums backdrop-blur-md"
                  >
                    <EyeIcon className="size-5" /> {views}
                  </p>
                  <button
                    type="button"
                    onClick={() => setSheet("menu")}
                    className="pointer-events-auto rounded-full bg-black/50 px-4 py-2.5 backdrop-blur-md active:scale-95"
                  >
                    {audience === "me" ? "Hidden: only you can see this" : `Shared with ${audience === "everyone" ? "everyone" : "friends"}`}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        <button type="button" aria-label="Next" onClick={() => go(1)} className={`${button} pointer-events-auto hidden bg-white/10 sm:flex`}>
          <NextIcon />
        </button>
      </div>

      {sheet === "menu" && person && story && (
        <Sheet onClose={() => setSheet((s) => (s === "menu" ? null : s))} label="Story options">
          {(closeSheet) =>
            mine ? (
              <div className="flex flex-col text-fg">
                <p className="px-3.5 pb-1 text-sm text-muted">Who can see all your stories</p>
                {AUDIENCES.map(({ id, label, note, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={audience === id}
                    className={menuRow}
                    onClick={async () => {
                      closeSheet();
                      if (id !== audience || live?.mine.some((s) => s.audience !== id))
                        await attempt(() => setStoryAudience(story.id, id));
                    }}
                  >
                    <Icon className="size-5 text-muted" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span>{label}</span>
                      <span className="text-[13px] font-normal text-muted">{note}</span>
                    </span>
                    {audience === id && <span className="font-bold text-accent-fg">✓</span>}
                  </button>
                ))}
                <button
                  type="button"
                  className={`${menuRow} text-danger-fg`}
                  onClick={() => setSheet("delete")}
                >
                  <TrashIcon /> Delete story
                </button>
              </div>
            ) : (
              <div className="flex flex-col text-fg">
                {!person.friend && (
                  <button
                    type="button"
                    className={menuRow}
                    disabled={["busy", "asked", "friends"].includes(askedNow)}
                    onClick={() => void ask()}
                  >
                    <PersonPlusIcon className={`size-5 ${askedNow === "asked" ? "text-ok-fg" : "text-accent-fg"}`} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span>
                        {askedNow === "asked"
                          ? "Friend request sent ✓"
                          : askedNow === "friends"
                            ? "You're friends now 🎉"
                            : "Add friend"}
                      </span>
                      <span role="status" className="text-[13px] font-normal text-muted">
                        {ASKED[askedNow]}
                      </span>
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  className={menuRow}
                  onClick={async () => {
                    closeSheet();
                    if (await attempt(() => hidePerson(person))) remove(person.stories.map((s) => s.id));
                  }}
                >
                  <EyeOffIcon className="size-5 text-muted" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">Hide stories from {nameOf(person)}</span>
                    <span className="text-[13px] font-normal text-muted">They won&apos;t be told.</span>
                  </span>
                </button>
                <button type="button" className={`${menuRow} text-danger-fg`} onClick={() => setSheet("report")}>
                  <FlagIcon /> Report story
                </button>
              </div>
            )
          }
        </Sheet>
      )}
      {sheet === "delete" && story && (
        <DeleteStorySheet
          onClose={() => setSheet(null)}
          onDelete={async () => {
            try {
              await deleteStory(story.id);
            } catch {
              return "Couldn't delete it. Check your connection and try again.";
            }
            setSheet(null);
            remove([story.id]);
            return null;
          }}
        />
      )}
      {sheet === "report" && story && (
        <ReportSheet
          title="Report story"
          note="You won't see this story again. They won't be told who reported it."
          onClose={() => setSheet(null)}
          onSubmit={async (reason, details) => {
            try {
              await reportStory(story.id, reason, details);
            } catch {
              return "Could not send report. Try again.";
            }
            setSheet(null);
            remove([story.id]);
            return null;
          }}
        />
      )}
    </div>,
    document.body,
  );
}
