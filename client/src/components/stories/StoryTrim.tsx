"use client";

import { type RefObject, memo, useEffect, useRef, useState } from "react";
import { type Clip, type Film, VIDEO_SECONDS, openFilm } from "@/lib/video";

const MIN_SECONDS = 1;
/** The handles sit just outside the part that's kept. Also the empty space at both ends of the strip. */
const HANDLE = 18;
const FRAME = 44;
const HEIGHT = 56;
/** Pictures kept ready on each side of the screen. */
const SPARE = 3;
/** How long the strip has to be still before it counts as let go. */
const STILL_MS = 160;

const limit = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** One small picture of the strip. */
const Frame = memo(function Frame({ film, time, left }: { film: Film; time: number; left: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let here = true;
    void film
      .frame(time, () => here)
      .then((picture) => {
        const el = ref.current;
        if (here && el && picture) el.getContext("2d")?.drawImage(picture, 0, 0, el.width, el.height);
      });
    return () => void (here = false);
  }, [film, time]);
  return (
    <canvas
      ref={ref}
      width={FRAME * 2}
      height={HEIGHT * 2}
      className="absolute top-0 h-full"
      style={{ left, width: FRAME }}
    />
  );
});

/** What can be dragged: the two ends, the strip itself, or the line that shows the play position. */
type Grip = "a" | "b" | "strip" | "head";
/** Seconds for each key. */
const STEPS: Record<string, number> = { ArrowLeft: -0.5, ArrowDown: -0.5, ArrowRight: 0.5, ArrowUp: 0.5 };

/**
 * Cuts a video. The strip shows at most a minute at a time: drag the ends to shorten it, slide the strip to choose
 * another part of a longer video, and tap it or drag the line to move the play position. Meanwhile the video above shows
 * the exact picture, and then plays the part that's kept.
 */
export function StoryTrim({
  file,
  video,
  paused,
  onCut,
}: {
  file: File;
  video: RefObject<HTMLVideoElement | null>;
  paused: boolean;
  /** For every change; `done` once the finger is off. */
  onCut: (clip: Clip, done: boolean) => void;
}) {
  const [film, setFilm] = useState<Film | null>(null);
  const [broken, setBroken] = useState(false);
  const [width, setWidth] = useState(0);
  /** Where the strip is, and the two ends measured from there. In seconds. */
  const [cut, setCut] = useState<{ at: number; a: number; b: number } | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const clip = useRef<Clip>({ from: 0, to: VIDEO_SECONDS });
  /** The moment to show while something is being dragged. */
  const showing = useRef<number | null>(null);
  /** Where it was playing before that. */
  const before = useRef(0);
  /** It's the play position that is moving, not an end. */
  const seeking = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ end: Grip; x: number; from: number; moved: boolean } | null>(null);
  const still = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    let here = true;
    let opened: Film | null = null;
    openFilm(file).then(
      (f) => {
        if (!here) return f.close();
        opened = f;
        clip.current = { from: 0, to: Math.min(f.length, VIDEO_SECONDS) };
        setFilm(f);
      },
      () => here && setBroken(true), // the story itself can't be prepared either, and says why
    );
    const size = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    size.observe(strip.current!);
    return () => {
      here = false;
      opened?.close();
      size.disconnect();
      clearTimeout(still.current);
    };
  }, [file]);

  const length = film?.length ?? 0;
  const span = Math.min(length, VIDEO_SECONDS);
  const { at, a, b } = cut ?? { at: 0, a: 0, b: span };
  const perSecond = span && width ? (width - 2 * HANDLE) / span : 0;
  const shortest = Math.min(MIN_SECONDS, span);

  // Plays only the part that's kept, over and over, and moves the line along with it.
  const look = useRef({ at, perSecond, paused });
  useEffect(() => {
    look.current = { at, perSecond, paused };
  });
  useEffect(() => {
    let next = requestAnimationFrame(function tick() {
      next = requestAnimationFrame(tick);
      const v = video.current;
      if (!v || !v.readyState) return;
      const { from, to } = clip.current;
      if (showing.current !== null) {
        if (!v.paused) v.pause();
        const want = limit(showing.current, 0, v.duration - 0.05);
        if (!v.seeking && Math.abs(v.currentTime - want) > 0.02) v.currentTime = want; // one at a time: slow phones keep up
      } else if (!v.seeking && (v.ended || v.currentTime >= to || v.currentTime < from - 0.2)) {
        v.currentTime = from;
        if (!look.current.paused) v.play().catch(() => {});
      }
      const { at, perSecond } = look.current;
      const now = limit(showing.current ?? v.currentTime, from, to);
      const el = line.current!;
      el.style.transform = `translate3d(${HANDLE + (now - at) * perSecond}px, 0, 0)`;
      el.style.opacity = perSecond && (showing.current === null || seeking.current) ? "1" : "0";
      if (el.ariaValueText !== clock(now)) {
        el.ariaValueText = clock(now);
        el.ariaValueNow = String(Math.floor(now));
      }
    });
    return () => cancelAnimationFrame(next);
  }, [video]);

  const change = (next: { at: number; a: number; b: number }, show: "from" | "to") => {
    setCut(next);
    clip.current = { from: next.at + next.a, to: Math.min(next.at + next.b, length) };
    if (showing.current === null) before.current = video.current?.currentTime ?? 0;
    seeking.current = false;
    showing.current = clip.current[show];
    onCut(clip.current, false);
  };
  /** Moves the play position, inside the part that's kept. */
  const seek = (to: number) => {
    seeking.current = true;
    before.current = showing.current = limit(to, clip.current.from, clip.current.to - 0.15);
  };
  const letGo = () => {
    const wasCut = !seeking.current;
    seeking.current = false;
    showing.current = null;
    const v = video.current;
    if (v) {
      // Goes on from where it was, unless that part was just cut off.
      const { from, to } = clip.current;
      v.currentTime = before.current >= from && before.current < to - 0.1 ? before.current : from;
      if (!paused) v.play().catch(() => {});
    }
    if (wasCut) onCut(clip.current, true);
  };
  const letGoSoon = () => {
    clearTimeout(still.current);
    still.current = setTimeout(() => {
      if (drag.current) letGoSoon();
      else letGo();
    }, STILL_MS);
  };
  const latest = useRef(letGoSoon);
  useEffect(() => {
    latest.current = letGoSoon;
  });

  const moveEnd = (end: "a" | "b", to: number) =>
    end === "a"
      ? change({ at, a: limit(to, 0, b - shortest), b }, "from")
      : change({ at, a, b: limit(to, a + shortest, span) }, "to");

  /** Longer than what fits: the strip itself can be moved. */
  const slides = length > span + 0.01;
  /** The moment under a finger. */
  const under = (x: number) => at + (x - box.current!.getBoundingClientRect().left - HANDLE) / perSecond;

  const onDown = (end: Grip) => (e: React.PointerEvent) => {
    if (!perSecond || drag.current || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      end,
      x: e.clientX,
      from: end === "strip" ? strip.current!.scrollLeft : end === "b" ? b : a,
      moved: false,
    };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < 2) return;
    d.moved = true;
    if (d.end === "head" || (d.end === "strip" && !slides)) seek(under(e.clientX));
    else if (d.end === "strip") {
      // The browser slides it for a finger by itself (and ends the touch here); a mouse needs help.
      if (e.pointerType === "mouse") strip.current!.scrollLeft = d.from - dx;
    } else moveEnd(d.end, d.from + dx / perSecond);
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const tapped = !d.moved && d.end === "strip" && e.type === "pointerup";
    if (tapped) seek(under(e.clientX));
    if (tapped || (d.moved && (d.end !== "strip" || !slides))) letGo();
  };
  const grab = (end: Grip) => ({
    onPointerDown: onDown(end),
    onPointerMove: onMove,
    onPointerUp: onUp,
    onPointerCancel: onUp,
  });

  const onScroll = () => {
    const el = strip.current!;
    if (!perSecond) return;
    const to = limit(el.scrollLeft / perSecond, 0, length - span);
    if (Math.abs(to - at) < 0.001) return;
    change({ at: to, a, b }, "from");
    latest.current();
  };

  const handle = (end: "a" | "b", label: string) => {
    const value = at + (end === "a" ? a : b);
    return (
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={Math.round(length)}
        aria-valuenow={Math.round(value)}
        aria-valuetext={clock(value)}
        {...grab(end)}
        onKeyDown={(e) => {
          const step = STEPS[e.key];
          if (!step) return;
          e.preventDefault();
          moveEnd(end, (end === "a" ? a : b) + step);
          letGoSoon();
        }}
        className={`absolute -inset-y-[3px] flex cursor-ew-resize touch-none items-center justify-center bg-white outline-offset-2 before:absolute before:-inset-y-2 ${
          end === "a"
            ? "right-full rounded-l-xl before:-left-5 before:right-0"
            : "left-full rounded-r-xl before:left-0 before:-right-5"
        }`}
        style={{ width: HANDLE }}
      >
        <span className="h-5 w-[3px] rounded-full bg-black/45" />
      </div>
    );
  };

  const each = perSecond ? FRAME / perSecond : 0; // seconds for each picture
  const first = each ? Math.max(Math.floor(at / each) - SPARE, 0) : 0;
  const last = each ? Math.min(Math.ceil((at + span) / each) + SPARE, Math.ceil(length / each)) : 0;
  const seconds = Math.round(b - a);

  return (
    <div hidden={broken} className="mx-3 mb-4 select-none" role="group" aria-label="Cut the video">
      <div ref={box} className="relative" style={{ height: HEIGHT }}>
        <div
          ref={strip}
          onScroll={onScroll}
          {...grab("strip")}
          className={`h-full overflow-x-auto overflow-y-hidden overscroll-x-contain rounded-xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
            slides ? "cursor-grab touch-pan-x active:cursor-grabbing" : "cursor-pointer touch-none"
          }`}
        >
          <div className="relative h-full" style={{ width: perSecond ? length * perSecond + 2 * HANDLE : "100%" }}>
            <div
              className={`absolute inset-y-0 overflow-hidden bg-white/12 ${film ? "" : "animate-pulse"}`}
              style={{ left: HANDLE, right: HANDLE }}
            >
              {film &&
                Array.from({ length: Math.max(last - first, 0) }, (_, i) => (
                  <Frame key={first + i} film={film} time={(first + i) * each} left={(first + i) * FRAME} />
                ))}
            </div>
          </div>
        </div>
        {perSecond > 0 && (
          <>
            <div
              className="pointer-events-none absolute inset-y-0 left-0 bg-black/65"
              style={{ width: HANDLE + a * perSecond }}
            />
            <div
              className="pointer-events-none absolute inset-y-0 right-0 bg-black/65"
              style={{ width: HANDLE + (span - b) * perSecond }}
            />
          </>
        )}
        <div
          ref={line}
          role="slider"
          tabIndex={perSecond ? 0 : -1}
          aria-label="Play position"
          aria-valuemin={0}
          aria-valuemax={Math.round(length)}
          aria-valuenow={0}
          {...grab("head")}
          onKeyDown={(e) => {
            const step = STEPS[e.key];
            if (!step) return;
            e.preventDefault();
            seek((showing.current ?? video.current?.currentTime ?? 0) + step);
            letGoSoon();
          }}
          className="absolute -inset-y-1.5 left-0 -ml-0.5 w-1 cursor-ew-resize touch-none rounded-full bg-white opacity-0 shadow before:absolute before:-inset-x-4 before:-inset-y-1.5 after:absolute after:-top-1 after:left-1/2 after:size-3 after:-translate-x-1/2 after:rounded-full after:bg-white after:shadow"
        />
        {perSecond > 0 && (
          <div
            className="pointer-events-none absolute inset-y-0 border-y-[3px] border-white *:pointer-events-auto"
            style={{ left: HANDLE + a * perSecond, width: (b - a) * perSecond }}
          >
            {handle("a", "Start")}
            {handle("b", "End")}
          </div>
        )}
      </div>
      <p className="mt-2 flex min-h-5 justify-between gap-3 text-[13px] text-white/70 tabular-nums">
        {perSecond > 0 && (
          <>
            <span className="text-white">
              {clock(at + a)} – {clock(at + b)} · {seconds} s
            </span>
            <span>{slides ? "Slide to choose, up to 1 minute" : "Drag the ends to cut"}</span>
          </>
        )}
      </p>
    </div>
  );
}
