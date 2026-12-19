"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CloseIcon, ImageIcon, MuteIcon, PauseIcon, PlayIcon, SpeakerIcon } from "@/components/chat/Icons";
import { type Audience, type Prepared, myStories, prepareStory, problemText, shareStory } from "@/lib/stories";
import { useBackToClose } from "@/lib/useBackToClose";
import { useScrollLock } from "@/lib/useScrollLock";
import type { Clip } from "@/lib/video";
import { AudiencePicker } from "./audience";
import { StoryTrim } from "./StoryTrim";

/** After cutting, shrinking starts again once nothing has changed for this long. */
const SETTLE_MS = 400;
const round =
  "absolute bottom-3 flex size-11 items-center justify-center rounded-full bg-black/45 ring-1 ring-white/25 active:scale-95";
const LAST_KEY = "ngc_story_audience";
/** The one my other stories have, or else the last one chosen. */
const lastAudience = (): Audience => {
  const now = myStories().at(-1)?.audience;
  if (now) return now;
  const a = localStorage.getItem(LAST_KEY);
  return a === "everyone" || a === "me" ? a : "friends";
};

/**
 * Full screen: the photo or video just picked, which part of the video, who can see it, and Share. Tapping the picture
 * picks another one. Shrinking runs meanwhile.
 */
export function StoryComposer({
  file,
  onChange,
  onClose,
}: {
  file: File;
  /** Lets them pick another file; it comes back as `file`. */
  onChange: () => void;
  onClose: () => void;
}) {
  const isVideo = !file.type.startsWith("image/");
  const [url, setUrl] = useState<string | null>(null);
  const [audience, setAudience] = useState<Audience>(lastAudience);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [sound, setSound] = useState(true);
  const [closing, setClosing] = useState(false);
  const [shownFile, setShownFile] = useState(file);
  if (file !== shownFile) {
    setShownFile(file);
    setUrl(null);
    setNote(null);
    setProblem(null);
    setPaused(false);
  }
  const job = useRef<{ result: Promise<Prepared>; progress: number; abort: AbortController } | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const pointer = useRef("");
  const clip = useRef<Clip | null>(null);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const shared = useRef(false);
  const closed = useRef(false);

  /** Starts shrinking, with the part chosen so far. */
  const prepare = useCallback(() => {
    clearTimeout(settle.current);
    const abort = new AbortController();
    const mine = {
      abort,
      progress: 0,
      result: prepareStory(file, clip.current, (p) => (mine.progress = Math.max(mine.progress, p)), abort.signal),
    };
    job.current = mine;
    mine.result.then(
      (r) => !abort.signal.aborted && r.silent && setNote("This browser can't keep the sound: it'll be posted silent."),
      (err) => !abort.signal.aborted && setProblem(problemText(err)),
    );
    return mine;
  }, [file]);

  useEffect(() => {
    const src = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address only exists while this is mounted
    setUrl(src);
    clip.current = null;
    prepare();
    return () => {
      URL.revokeObjectURL(src);
      clearTimeout(settle.current);
      if (!shared.current) job.current?.abort.abort();
    };
  }, [file, prepare]);

  // Plays with sound if the browser lets it before anything is tapped, and else silently until the sound is turned on.
  useEffect(() => {
    const v = video.current;
    if (!url || !v) return;
    v.muted = !sound;
    if (paused) return v.pause();
    v.play().catch((err: Error) => {
      if (err.name === "NotAllowedError" && !v.muted) setSound(false);
    });
  }, [url, sound, paused]);

  const change = () => {
    if (!closed.current) onChange();
  };

  const cut = (part: Clip, done: boolean) => {
    if (closed.current) return;
    clip.current = part;
    clearTimeout(settle.current);
    if (!job.current?.abort.signal.aborted) {
      job.current?.abort.abort(); // it was making the wrong part
      setProblem(null);
      setNote(null);
    }
    if (done) settle.current = setTimeout(prepare, SETTLE_MS);
  };

  useScrollLock();
  const leave = useCallback(() => {
    if (closed.current) return;
    closed.current = true;
    setClosing(true);
    setTimeout(onClose, 220);
  }, [onClose]);
  const dropBackStep = useBackToClose(leave);
  const close = useCallback(() => {
    leave();
    dropBackStep();
  }, [leave, dropBackStep]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const share = () => {
    if (!job.current || problem || closed.current) return;
    const current = job.current.abort.signal.aborted ? prepare() : job.current; // shared right after cutting
    shared.current = true;
    localStorage.setItem(LAST_KEY, audience);
    void shareStory(current.result, () => current.progress, audience);
    close();
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New story"
      className="fixed inset-0 z-[55] flex touch-none flex-col bg-black text-white [animation:sheet-up_280ms_cubic-bezier(0.2,0.8,0.2,1)]"
      style={{
        transform: closing ? "translateY(100%)" : undefined,
        transition: "transform 220ms cubic-bezier(0.4, 0, 1, 1)",
      }}
    >
      <div className="relative min-h-0 flex-1">
        {/* Tapping the picture picks another one. With a mouse, clicking a video pauses and plays it, as everywhere else. */}
        <div
          className="absolute inset-0 cursor-pointer"
          onPointerDown={(e) => (pointer.current = e.pointerType)}
          onClick={() => (isVideo && pointer.current === "mouse" ? setPaused((p) => !p) : change())}
        >
          {url &&
            (isVideo ? (
              <video
                key={url}
                ref={video}
                src={url}
                muted
                playsInline
                className="absolute inset-0 size-full object-contain"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- a local picture
              <img src={url} alt="Your photo" className="absolute inset-0 size-full object-contain" />
            ))}
        </div>
        <button
          type="button"
          onClick={change}
          aria-label="Choose another photo or video"
          className="absolute right-3 flex h-11 items-center gap-2 rounded-full bg-black/45 px-4 text-sm font-semibold ring-1 ring-white/25 active:scale-95"
          style={{ top: "max(0.75rem, env(safe-area-inset-top))" }}
        >
          <ImageIcon className="size-5" /> Change
        </button>
        {url && isVideo && (
          <>
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? "Play" : "Pause"}
              className={`left-3 ${round}`}
            >
              {paused ? <PlayIcon /> : <PauseIcon />}
            </button>
            <button
              type="button"
              onClick={() => setSound((s) => !s)}
              aria-label={sound ? "Turn sound off" : "Turn sound on"}
              className={`right-3 ${round}`}
            >
              {sound ? <SpeakerIcon /> : <MuteIcon />}
            </button>
          </>
        )}
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className="absolute left-3 flex size-11 items-center justify-center rounded-full bg-black/45 active:scale-95"
          style={{ top: "max(0.75rem, env(safe-area-inset-top))" }}
        >
          <CloseIcon className="size-5" />
        </button>
      </div>
      <div
        className="mx-auto w-full max-w-md px-4 pt-4"
        style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
      >
        {url && isVideo && <StoryTrim key={url} file={file} video={video} paused={paused} onCut={cut} />}
        {problem ? (
          <p role="alert" className="mb-3 text-center text-sm font-medium text-rose-300">
            {problem}
          </p>
        ) : (
          note && <p className="mb-3 text-center text-sm text-amber-200">{note}</p>
        )}
        <AudiencePicker value={audience} onChange={setAudience} />
        <button
          type="button"
          onClick={share}
          disabled={!!problem}
          className="mt-3 w-full rounded-full bg-linear-to-r from-violet-600 to-fuchsia-600 py-3.5 text-base font-semibold transition active:scale-[0.98] disabled:opacity-40"
        >
          Share story
        </button>
        <p className="mt-2 text-center text-xs text-white/50">Gone after 24 hours.</p>
      </div>
    </div>,
    document.body,
  );
}
