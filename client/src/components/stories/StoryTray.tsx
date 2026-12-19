"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BackIcon, EyeOffIcon, NextIcon, PlusIcon } from "@/components/chat/Icons";
import { friendName, useFriendNames } from "@/lib/friends";
import { usePrefs } from "@/lib/prefs";
import {
  ME,
  type Story,
  type StoryPerson,
  dismissUpload,
  loadMoreStories,
  myself,
  retryUpload,
  unhideEveryone,
  useSeen,
  useStories,
  useUpload,
} from "@/lib/stories";
import { useMouseScroll } from "@/lib/useMouseScroll";
import { StoryComposer } from "./StoryComposer";
import { StoryViewer } from "./StoryViewer";

const CIRCLE = "size-[70px] rounded-full";
/** One place in the row. Only the ones near the screen are in the page, so a long row scrolls like a short one. */
const TILE = "absolute top-1 flex w-[74px] flex-col items-center gap-1.5";
const STEP = 84;
const EDGE = 18;
/** The line between friends and strangers. */
const LINE = 21;
/** Tiles kept ready on each side of the screen. */
const SPARE = 4;
/** Tiles left before more are fetched. */
const LOAD_AHEAD = 8;
const NOBODY: StoryPerson[] = [];

/** Starts loading a photo story while the finger is still going down. */
const warm = (s: Story | undefined) => {
  if (s?.kind === "image") new Image().src = s.url;
};

function Picture({ story, name }: { story: Story | undefined; name: string }) {
  if (story?.thumb) {
    // eslint-disable-next-line @next/next/no-img-element -- already tiny, straight from storage
    return <img src={story.thumb} alt="" draggable={false} className="size-full rounded-full object-cover" />;
  }
  return (
    <span className="flex size-full items-center justify-center rounded-full bg-surface-2 text-xl font-bold text-fg-2">
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

/** The ring that fills while a story is being sent. */
function UploadRing({ progress }: { progress: number }) {
  return (
    <svg viewBox="0 0 70 70" className="absolute inset-0 -rotate-90" aria-hidden>
      <circle cx="35" cy="35" r="33.5" fill="none" strokeWidth="3" className="stroke-surface-3" />
      <circle
        cx="35"
        cy="35"
        r="33.5"
        fill="none"
        strokeWidth="3"
        strokeLinecap="round"
        pathLength={1}
        strokeDasharray={1}
        strokeDashoffset={1 - Math.max(progress, 0.03)}
        className="stroke-fuchsia-500 transition-[stroke-dashoffset] duration-300"
      />
    </svg>
  );
}

const Waiting = ({ left }: { left: number }) => (
  <li aria-hidden className={`${TILE} animate-pulse`} style={{ left }}>
    <span className={`${CIRCLE} bg-fg/7`} />
    <span className="h-3 w-10 rounded-full bg-fg/7" />
  </li>
);

/**
 * The row of stories on the home page: mine, then friends', then strangers' in a random order. More strangers are
 * fetched while scrolling towards the end. Can be turned off in Customize.
 */
export function StoryTray() {
  return usePrefs().stories ? <StoryRow /> : null;
}

function StoryRow() {
  const stories = useStories();
  const seen = useSeen();
  const names = useFriendNames();
  const upload = useUpload();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [open, setOpen] = useState<{ people: StoryPerson[]; start: number } | null>(null);
  // The page stays alive in the background: don't come back to an open story.
  useLayoutEffect(
    () => () => {
      setOpen(null);
      setFile(null);
    },
    [],
  );

  const isNew = (p: StoryPerson) => p.stories.some((s) => !seen[s.id]);
  const firstNew = (p: StoryPerson) => (p.id === ME ? 0 : Math.max(p.stories.findIndex((s) => !seen[s.id]), 0));
  const nameOf = (p: StoryPerson) =>
    p.friend ? friendName(names[p.friend.friendId], { since: p.friend.since, name: p.name }) : p.name || "Stranger";
  const friendList = stories?.friends ?? NOBODY;
  const strangers = stories?.strangers ?? NOBODY;
  const friends = [...friendList.filter(isNew), ...friendList.filter((p) => !isNew(p))];
  const people = [...friends, ...strangers];
  const mine = stories?.mine ?? [];
  const hasMore = !!stories?.next;
  const sending = !!upload && !upload.error;

  // ---------- which tiles are near the screen ----------

  const row = useRef<HTMLDivElement>(null);
  useMouseScroll(row);
  const [near, setNear] = useState({ from: 0, to: 12 });
  const [edges, setEdges] = useState({ left: false, right: false });
  const line = friends.length && strangers.length ? LINE : 0;
  const friendCount = friends.length;
  /** Where a tile starts. My own story is in place 0, so everyone moves one over. */
  const leftOf = useCallback((i: number) => EDGE + (i + 1) * STEP + (i >= friendCount ? line : 0), [friendCount, line]);
  const extra = !stories ? 3 : (hasMore ? 1 : 0) + (stories.hidden ? 1 : 0);
  const width = leftOf(people.length + extra) - (STEP - 74) + EDGE;

  const look = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const { scrollLeft, clientWidth, scrollWidth } = el;
    const from = Math.max(Math.floor((scrollLeft - EDGE - line) / STEP) - 1 - SPARE, 0);
    const to = Math.ceil((scrollLeft + clientWidth - EDGE) / STEP) + SPARE;
    const left = scrollLeft > 4;
    const right = scrollLeft + clientWidth < scrollWidth - 4;
    // Most scroll events change nothing here, and then React does nothing.
    setNear((n) => (n.from === from && n.to === to ? n : { from, to }));
    setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
  }, [line]);

  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const size = new ResizeObserver(look); // also runs once right away
    size.observe(el);
    return () => size.disconnect();
  }, [look, width]);

  useEffect(() => {
    if (hasMore && near.to + LOAD_AHEAD >= people.length) void loadMoreStories();
  }, [hasMore, near.to, people.length]);

  const page = (way: 1 | -1) =>
    row.current?.scrollBy({ left: way * (row.current.clientWidth - STEP), behavior: "smooth" });

  // ---------- watching and adding ----------

  const strangersOnly = open?.people[0]?.id !== ME;
  const watching = useMemo(() => {
    if (!open) return NOBODY;
    if (!strangersOnly) return open.people;
    const there = new Set(open.people.map((p) => p.id));
    return [...open.people, ...strangers.filter((p) => !there.has(p.id))];
  }, [open, strangersOnly, strangers]);

  const ids = useRef<string[]>([]);
  useEffect(() => {
    ids.current = people.map((p) => p.id);
  });
  /** The row follows along behind the viewer, so closing goes back into the right picture. */
  const follow = useCallback(
    (id: string) => {
      const el = row.current;
      const i = ids.current.indexOf(id);
      if (!el || i < 0) return;
      const left = leftOf(i);
      if (left < el.scrollLeft + EDGE) el.scrollLeft = left - EDGE;
      else if (left + STEP > el.scrollLeft + el.clientWidth) el.scrollLeft = left + STEP + EDGE - el.clientWidth;
    },
    [leftOf],
  );

  if (stories && !stories.ready) return null;

  const add = () => !sending && fileRef.current?.click();
  const myStory = () => {
    if (!mine.length) return add();
    setOpen({ people: [myself(mine)], start: 0 });
  };

  const tile = (p: StoryPerson, i: number) => (
    <li key={p.id} className={TILE} style={{ left: leftOf(i) }} aria-posinset={i + 2}>
      <button
        type="button"
        onPointerDown={() => warm(p.stories[firstNew(p)])}
        onClick={() => setOpen({ people, start: i })}
        aria-label={`${nameOf(p)}'s story${isNew(p) ? ", new" : ""}`}
        data-story-tile={p.id}
        className={`${CIRCLE} p-[3px] transition-transform duration-200 active:scale-92 ${
          isNew(p) ? "bg-linear-to-tr from-violet-500 to-fuchsia-500" : "bg-surface-3"
        }`}
      >
        <span className="block size-full rounded-full bg-bg p-[2px]">
          <Picture story={p.stories.at(-1)} name={nameOf(p)} />
        </span>
      </button>
      <span className={`w-full truncate text-center text-xs ${isNew(p) ? "font-medium text-fg" : "text-muted"}`}>
        {nameOf(p)}
      </span>
    </li>
  );

  const arrow =
    "absolute top-[21px] z-10 hidden size-9 items-center justify-center rounded-full border border-line-strong bg-surface text-fg-2 shadow-lg transition hover:text-fg active:scale-95 sm:pointer-fine:flex";

  return (
    <section aria-label="Stories" data-stories className="relative -mx-5 pt-1">
      <div
        ref={row}
        onScroll={look}
        data-story-row
        className="overflow-x-auto overscroll-x-contain select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <ul className="relative h-[98px]" style={{ width }}>
          <li className={TILE} style={{ left: EDGE }}>
            <div className="relative">
              <button
                type="button"
                onClick={myStory}
                aria-label={mine.length ? "Your story" : "Add a story"}
                data-story-tile={ME}
                className={`${CIRCLE} relative block p-[5px] transition-transform duration-200 active:scale-92 ${
                  sending ? "" : mine.length ? "bg-surface-3" : "border-2 border-dashed border-line-strong"
                }`}
              >
                {mine.length ? (
                  <Picture story={mine.at(-1)} name="You" />
                ) : (
                  <span className="flex size-full items-center justify-center rounded-full bg-surface-2 text-fg-2">
                    <PlusIcon className="size-6" />
                  </span>
                )}
                {sending && <UploadRing progress={upload.progress} />}
              </button>
              {mine.length > 0 && !sending && (
                <button
                  type="button"
                  onClick={add}
                  aria-label="Add another story"
                  className="absolute -right-1 -bottom-1 flex size-7 items-center justify-center rounded-full border-2 border-bg bg-violet-600 text-white before:absolute before:-inset-1.5 active:scale-90"
                >
                  <PlusIcon className="size-4" />
                </button>
              )}
            </div>
            <span className="w-full truncate text-center text-xs text-muted">{sending ? "Sharing…" : "Your story"}</span>
          </li>
          {!stories && [0, 1, 2].map((i) => <Waiting key={i} left={leftOf(i)} />)}
          {people.slice(near.from, near.to).map((p, i) => tile(p, near.from + i))}
          {line > 0 && (
            <li aria-hidden className="absolute top-5 h-10 w-px bg-line-strong" style={{ left: leftOf(friendCount) - LINE + 5 }} />
          )}
          {hasMore && <Waiting left={leftOf(people.length)} />}
          {!!stories?.hidden && (
            <li className={TILE} style={{ left: leftOf(people.length + (hasMore ? 1 : 0)) }}>
              <button
                type="button"
                onClick={() => void unhideEveryone().catch(() => {})}
                className={`${CIRCLE} flex items-center justify-center bg-surface-2 text-muted active:scale-92`}
                aria-label={`Show hidden stories again (${stories.hidden})`}
              >
                <EyeOffIcon />
              </button>
              <span className="w-full text-center text-xs leading-tight text-muted">Show hidden</span>
            </li>
          )}
          {stories && !people.length && !stories.hidden && (
            <li className="absolute top-1 flex h-[70px] w-56 items-center text-sm text-balance text-muted" style={{ left: leftOf(0) }}>
              Share a photo or a short video. It&apos;s gone in 24 hours.
            </li>
          )}
        </ul>
      </div>
      {edges.left && (
        <button type="button" onClick={() => page(-1)} aria-label="Earlier stories" className={`${arrow} left-2`}>
          <BackIcon />
        </button>
      )}
      {edges.right && (
        <button type="button" onClick={() => page(1)} aria-label="More stories" className={`${arrow} right-2`}>
          <NextIcon />
        </button>
      )}
      {upload?.error && (
        <div role="alert" className="mx-5 mt-2 flex items-center gap-3 rounded-2xl bg-surface px-4 py-2.5 text-sm">
          <span className="min-w-0 flex-1 text-danger-fg">{upload.error}</span>
          <button type="button" onClick={retryUpload} className="shrink-0 font-semibold text-accent-fg">
            Try again
          </button>
          <button type="button" onClick={dismissUpload} className="shrink-0 font-semibold text-muted">
            Dismiss
          </button>
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        hidden
        data-story-file
        onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = ""; // so the same one can be picked again
          if (picked) setFile(picked);
        }}
      />
      {file && <StoryComposer file={file} onChange={() => fileRef.current?.click()} onClose={() => setFile(null)} />}
      {open && (
        <StoryViewer
          people={watching}
          start={open.start}
          startOf={firstNew}
          loadMore={strangersOnly ? loadMoreStories : undefined}
          onPerson={follow}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}
