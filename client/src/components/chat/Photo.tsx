"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { REACTIONS, type ChatMessage } from "@/lib/chat";
import { useChatImage } from "@/lib/image";
import { useScrollLock } from "@/lib/useScrollLock";
import { CloseIcon, ReplyIcon, TrashIcon } from "./Icons";

/** Room a photo takes in a bubble, worked out from its size so nothing jumps when it loads. */
function boxFor({ w, h }: { w: number; h: number }) {
  const width = Math.round(Math.min(260, (320 * w) / h, w));
  return { width, aspectRatio: `${w} / ${h}` };
}

/** A photo inside a message bubble. Tap opens it full screen. */
export function PhotoInBubble({ msg, onOpen }: { msg: ChatMessage; onOpen?: () => void }) {
  const url = useChatImage(msg.id);
  if (!msg.image) return null;
  if (url === "gone") {
    return <p className="px-3.5 py-2 text-[15px] italic opacity-75">Photo no longer available</p>;
  }
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (url) onOpen?.();
      }}
      aria-label="Open photo"
      data-photo
      className="block max-w-full overflow-hidden rounded-[inherit] bg-fg/10"
      style={boxFor(msg.image)}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing for next/image to do
        <img
          src={url}
          alt="Photo"
          draggable={false}
          className="size-full object-cover [animation:fade-in_200ms_ease-out]"
        />
      ) : (
        <span className="block size-full animate-pulse bg-fg/10" />
      )}
    </button>
  );
}

const DISMISS_PX = 110;
const FLICK_PX_PER_MS = 0.5;
const EXIT_MS = 260;
const BUBBLE_RADIUS = 20; // the chat bubble's corner (rounded-[20px])

/** Where the photo sits in the chat, if that's on screen right now. */
function bubbleRect(messageId: string): DOMRect | null {
  const el = document.querySelector(`#msg-${CSS.escape(messageId)} [data-photo]`);
  const r = el?.getBoundingClientRect();
  if (!r || !r.width || r.bottom < 0 || r.top > window.innerHeight) return null;
  return r;
}

/**
 * The transform that puts the full-screen photo exactly over its bubble. `dy` and `scale` are what the photo
 * has right now (while dragged), so the move starts from where it is.
 */
function toBubble(img: HTMLImageElement, messageId: string, dy = 0, scale = 1) {
  const target = bubbleRect(messageId);
  if (!target) return null;
  const r = img.getBoundingClientRect();
  const w = r.width / scale;
  if (!w) return null;
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2 - dy;
  const k = target.width / w;
  return {
    transform: `translate(${target.left + target.width / 2 - cx}px, ${target.top + target.height / 2 - cy}px) scale(${k})`,
    radius: BUBBLE_RADIUS / k,
  };
}

/**
 * A photo full screen, with reactions and reply underneath. It grows out of its bubble in the chat. Drag it up or
 * down to close: it follows the finger and the background fades; let go far enough (or flick) and it keeps going
 * off screen at the finger's speed, otherwise it springs back. Closed any other way, it fades out.
 */
export function PhotoViewer({
  msg,
  onClose,
  onReact,
  onReply,
  onUnsend,
}: {
  msg: ChatMessage;
  onClose: () => void;
  onReact?: (id: string, emoji: string) => void;
  onReply?: (msg: ChatMessage) => void;
  /** Takes back one of my own. */
  onUnsend?: (msg: ChatMessage) => void;
}) {
  useScrollLock();
  const url = useChatImage(msg.id);
  const [dy, setDy] = useState(0);
  const [dragging, setDragging] = useState(false);
  /** Set once closing starts: thrown off screen (to `y`, over `ms`) after a drag, or a plain fade. */
  const [leaving, setLeaving] = useState<{ y: number; ms: number } | "fade" | null>(null);
  /** Opening: starts over the bubble, then grows to full screen. */
  const [entering, setEntering] = useState<{ transform: string; radius: number } | null>(null);
  const [entered, setEntered] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  /** The same as `dy`, for the close handler (kept in step wherever `dy` changes). */
  const dyRef = useRef(0);
  const drag = useRef<{ id: number; y: number; samples: { y: number; t: number }[]; moved: boolean } | null>(null);
  const justDragged = useRef(false);

  const closing = useRef(false);
  /** Bubble in the chat, hidden while the photo is out of it. */
  const bubbleEl = useRef<HTMLElement | null>(null);
  /** `velocity` (px/ms) is how fast the finger was going when let go: the photo carries on at that speed. */
  const close = useCallback(
    (velocity = 0) => {
      if (closing.current) return;
      closing.current = true;
      if (bubbleEl.current) bubbleEl.current.style.visibility = ""; // shows through as the background fades
      const d = dyRef.current;
      let ms = EXIT_MS;
      if (d === 0) setLeaving("fade");
      else {
        const dir = Math.sign(d); // the way it was dragged
        const to = dir * (window.innerHeight + 40);
        const speed = Math.max(Math.abs(velocity), 1.6); // at least a brisk throw, never a slow drift
        ms = Math.round(Math.min(Math.max(Math.abs(to - d) / speed, 160), EXIT_MS));
        setLeaving({ y: to, ms });
      }
      setTimeout(onClose, ms);
    },
    [onClose],
  );

  /** Once the photo is laid out: jump onto the bubble, then animate to full size on the next frame. */
  const grow = () => {
    const img = imgRef.current;
    const from = img && toBubble(img, msg.id);
    if (!from) return setEntered(true);
    setEntering(from);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setEntered(true);
        setTimeout(() => setEntering(null), 320); // from then on, let-go springs back with a bounce
      }),
    );
  };

  // While the photo is out of its bubble, the bubble shows an empty spot, so there's never two of it.
  useEffect(() => {
    const el = document.querySelector<HTMLElement>(`#msg-${CSS.escape(msg.id)} [data-photo]`);
    if (!el) return;
    bubbleEl.current = el;
    el.style.visibility = "hidden";
    return () => {
      el.style.visibility = "";
      bubbleEl.current = null;
    };
  }, [msg.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation(); // don't let the page treat Esc as "skip"
      close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (leaving !== null || !e.isPrimary) return;
    drag.current = { id: e.pointerId, y: e.clientY, samples: [{ y: e.clientY, t: e.timeStamp }], moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const off = e.clientY - d.y;
    if (!d.moved && Math.abs(off) < 6) return;
    if (!d.moved) {
      d.moved = true;
      setDragging(true);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    d.samples = [...d.samples, { y: e.clientY, t: e.timeStamp }].filter((s) => e.timeStamp - s.t <= 100);
    dyRef.current = off;
    setDy(off);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !d.moved) return;
    justDragged.current = true; // the click that follows a drag isn't a tap
    setTimeout(() => (justDragged.current = false), 0);
    setDragging(false);
    const first = d.samples[0];
    const last = d.samples.at(-1)!;
    const v = last.t > first.t ? (last.y - first.y) / (last.t - first.t) : 0;
    const off = e.clientY - d.y;
    if (Math.abs(off) > DISMISS_PX || (Math.abs(v) > FLICK_PX_PER_MS && Math.abs(off) > 24)) close(v);
    else {
      dyRef.current = 0;
      setDy(0);
    }
  };

  const pull = Math.min(Math.abs(dy) / 500, 1);
  const glide = `transform ${EXIT_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1), border-radius ${EXIT_MS}ms ease, opacity ${EXIT_MS}ms ease`;
  const photoStyle: React.CSSProperties =
    leaving && leaving !== "fade"
      ? // Linear-ish at first so it keeps the finger's speed, no change in size.
        {
          transform: `translateY(${leaving.y}px)`,
          transition: `transform ${leaving.ms}ms cubic-bezier(0.4, 0.6, 0.7, 1)`,
        }
      : leaving === "fade"
        ? { opacity: 0, transition: `opacity ${EXIT_MS - 60}ms ease` }
        : !entered
          ? // Until it's measured, keep it invisible so it doesn't flash at full size first.
            entering
            ? { transform: entering.transform, borderRadius: entering.radius, transition: "none" }
            : { opacity: 0, transition: "none" }
          : {
              transform: `translateY(${dy}px)`,
              borderRadius: 0,
              transition: dragging
                ? "none"
                : entering
                  ? `${glide}, transform 300ms cubic-bezier(0.2, 0.8, 0.2, 1)`
                  : "transform 380ms cubic-bezier(0.34, 1.45, 0.64, 1)",
            };
  const fade = leaving !== null ? 0 : 1 - pull * 1.4;
  const backdropMs = leaving && leaving !== "fade" ? leaving.ms : EXIT_MS;
  const chrome: React.CSSProperties = {
    opacity: dragging || leaving !== null ? 0 : 1,
    transition: "opacity 160ms ease",
  };

  const tapOutside = () => {
    if (!justDragged.current) close();
  };

  return createPortal(
    <div role="dialog" aria-label="Photo" className="fixed inset-0 z-[60] flex flex-col" onClick={tapOutside}>
      <div
        className="absolute inset-0 bg-black/95 [animation:fade-in_160ms_ease-out]"
        style={{ opacity: Math.max(fade, 0), transition: dragging ? "none" : `opacity ${backdropMs}ms ease` }}
      />
      <div
        className="relative flex justify-end p-3"
        style={{ ...chrome, paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            close();
          }}
          aria-label="Close"
          className="flex size-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
        >
          <CloseIcon className="size-5" />
        </button>
      </div>
      <div
        className="relative flex min-h-0 flex-1 touch-none items-center justify-center px-2 select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {url && url !== "gone" && (
          // eslint-disable-next-line @next/next/no-img-element -- a local object URL
          <img
            src={url}
            alt="Photo"
            draggable={false}
            ref={imgRef}
            onLoad={grow}
            onClick={(e) => e.stopPropagation()}
            style={photoStyle}
            className="max-h-full max-w-full object-contain will-change-transform"
          />
        )}
      </div>
      {(onReact || onReply) && (
        <div
          className="relative flex justify-center p-3"
          style={{ ...chrome, paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-0.5 rounded-full bg-white/10 p-1.5">
            {onReact &&
              REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    onReact(msg.id, emoji);
                    close();
                  }}
                  className={`flex size-9 items-center justify-center rounded-full text-2xl sm:size-10 transition-transform hover:scale-125 active:scale-95 ${
                    msg.reactions?.me === emoji ? "bg-white/20" : ""
                  }`}
                >
                  {emoji}
                </button>
              ))}
            {onReply && (
              <>
                <span className="mx-1 h-7 w-px bg-white/15" />
                <button
                  type="button"
                  onClick={() => {
                    onReply(msg);
                    close();
                  }}
                  aria-label="Reply"
                  className="flex size-9 items-center justify-center rounded-full text-white hover:bg-white/15 sm:size-10"
                >
                  <ReplyIcon />
                </button>
              </>
            )}
            {onUnsend && msg.from === "me" && (
              <button
                type="button"
                onClick={() => {
                  onUnsend(msg);
                  close();
                }}
                aria-label="Unsend"
                title="Unsend"
                className="flex size-9 items-center justify-center rounded-full text-rose-300 hover:bg-white/15 sm:size-10"
              >
                <TrashIcon />
              </button>
            )}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
