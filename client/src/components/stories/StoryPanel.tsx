"use client";

import { useEffect, useRef, useState } from "react";
import { markSeen, type Story } from "@/lib/stories";

const IMAGE_MS = 5000;
const BROKEN_MS = 2500;
/** Loading longer than this shows the spinner. */
const SPINNER_MS = 350;

function Media({
  story,
  current,
  mediaRef,
  onBroken,
  onEnded,
}: {
  story: Story;
  current: boolean;
  mediaRef?: React.Ref<HTMLImageElement | HTMLVideoElement>;
  onBroken: () => void;
  onEnded: () => void;
}) {
  const cls = "absolute inset-0 size-full object-contain";
  return (
    <div className={`absolute inset-0 ${current ? "" : "invisible"}`}>
      {story.thumb && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- tiny, behind the story */}
          <img src={story.thumb} alt="" className="absolute inset-0 size-full scale-125 object-cover opacity-50 blur-2xl" />
          {/* eslint-disable-next-line @next/next/no-img-element -- shown until the story itself has loaded */}
          <img src={story.thumb} alt="" className={cls} />
        </>
      )}
      {story.kind === "video" ? (
        <video
          ref={mediaRef as React.Ref<HTMLVideoElement>}
          src={story.url}
          playsInline
          preload="auto"
          disablePictureInPicture
          onError={onBroken}
          onEnded={onEnded}
          className={cls}
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- already small, straight from storage
        <img ref={mediaRef as React.Ref<HTMLImageElement>} src={story.url} alt="Story" onError={onBroken} className={cls} />
      )}
    </div>
  );
}

const isReady = (el: HTMLImageElement | HTMLVideoElement) =>
  el instanceof HTMLVideoElement ? el.readyState >= 2 : el.complete && el.naturalWidth > 0;

/**
 * One person's stories: the current one, and the next already loading behind it. The bars on top move straight from
 * the browser's frames, without React, so they stay smooth.
 */
export function StoryPanel({
  stories,
  at,
  active,
  again,
  playing,
  sound,
  onSoundBlocked,
  onDone,
  hideChrome,
  children,
}: {
  stories: Story[];
  /** Which story is showing. */
  at: number;
  /** The person on screen (not one waiting to the side). */
  active: boolean;
  /** Another number starts the story over. */
  again: number;
  playing: boolean;
  sound: boolean;
  /** The browser only allows this video without sound. */
  onSoundBlocked: () => void;
  onDone: () => void;
  hideChrome: boolean;
  /** Who it's from, and the buttons. */
  children: React.ReactNode;
}) {
  const story = stories[at];
  const media = useRef<HTMLImageElement | HTMLVideoElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const spinner = useRef<HTMLSpanElement>(null);
  const [broken, setBroken] = useState<string[]>([]);
  const isBroken = broken.includes(story.id);
  const latest = useRef({ playing, onDone, onSoundBlocked });
  useEffect(() => {
    latest.current = { playing, onDone, onSoundBlocked };
  });

  // A story starts from the beginning each time it comes on screen.
  useEffect(() => {
    if (!active) return;
    const el = media.current;
    if (el instanceof HTMLVideoElement) el.currentTime = 0;
    let shown = 0;
    let waiting = 0;
    let last = performance.now();
    let done = false;
    let frame = requestAnimationFrame(function tick(now) {
      const dt = Math.min(now - last, 100);
      last = now;
      const m = media.current;
      const ready = !!m && isReady(m);
      waiting = ready || isBroken ? 0 : waiting + dt;
      if (spinner.current) spinner.current.style.opacity = waiting > SPINNER_MS ? "1" : "0";
      let part = 0;
      if (m instanceof HTMLVideoElement && !isBroken) part = m.duration ? m.currentTime / m.duration : 0;
      else {
        if (latest.current.playing && (ready || isBroken)) shown += dt;
        part = shown / (isBroken ? BROKEN_MS : IMAGE_MS);
        if (part >= 1 && !done) {
          done = true;
          latest.current.onDone();
        }
      }
      if (ready) markSeen(story.id);
      if (bar.current) bar.current.style.transform = `scaleX(${Math.min(part, 1)})`;
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [active, again, story.id, isBroken]);

  useEffect(() => {
    const v = media.current;
    if (!(v instanceof HTMLVideoElement)) return;
    if (!active || !playing) return void v.pause();
    v.muted = !sound;
    v.play().catch((err: Error) => {
      if (err.name !== "NotAllowedError" || v.muted) return;
      latest.current.onSoundBlocked();
      v.muted = true;
      void v.play().catch(() => {});
    });
  }, [active, playing, sound, story.id]);

  return (
    <>
      {/* The next one waits behind this one, already loading. Same keys, so it's kept when its turn comes. */}
      {stories.slice(at, at + (active ? 2 : 1)).map((s, i) => (
        <Media
          key={s.id}
          story={s}
          current={i === 0}
          mediaRef={i === 0 ? media : undefined}
          onBroken={() => setBroken((b) => (b.includes(s.id) ? b : [...b, s.id]))}
          onEnded={() => i === 0 && active && onDone()}
        />
      ))}
      {isBroken && (
        <p className="absolute inset-0 flex items-center justify-center bg-black/60 text-[15px] text-white/80">
          This story isn&apos;t available anymore.
        </p>
      )}
      <span
        ref={spinner}
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-1/2 -mt-4 -ml-4 size-8 rounded-full border-[3px] border-white/30 border-t-white opacity-0 transition-opacity duration-200 [animation:spin_800ms_linear_infinite]"
      />
      <div
        className={`absolute inset-x-0 top-0 bg-linear-to-b from-black/60 to-transparent px-3 pb-8 transition-opacity duration-200 ${hideChrome ? "opacity-0" : ""}`}
        style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
      >
        <div className="flex gap-1" aria-hidden>
          {stories.map((s, i) => (
            <span key={s.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/35">
              <span
                // A new element for each turn, so an old width never shows for a moment.
                key={i === at ? "now" : i < at ? "before" : "after"}
                ref={i === at ? bar : undefined}
                className="block size-full origin-left rounded-full bg-white"
                style={{ transform: `scaleX(${i < at ? 1 : 0})` }}
              />
            </span>
          ))}
        </div>
        {children}
      </div>
    </>
  );
}
