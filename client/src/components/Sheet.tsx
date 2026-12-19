"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useIsMobile } from "@/lib/useMediaQuery";
import { useScrollLock } from "@/lib/useScrollLock";

const EXIT_MS = 220;
const DRAG_CLOSE_PX = 110;
const FLICK_VELOCITY = 0.5; // px per ms
const FLICK_WINDOW_MS = 100;

/** Lets anything inside a sheet/menu close it with the exit animation. */
const CloseCtx = createContext<() => void>(() => {});
export const useCloseSheet = () => useContext(CloseCtx);
export const CloseProvider = CloseCtx.Provider;

function WithClose({ render }: { render: (close: () => void) => React.ReactNode }) {
  return render(useCloseSheet());
}

/**
 * Bottom sheet on mobile (drag down to dismiss), centered dialog on larger screens.
 * Closes on outside tap and Esc, always with an exit animation. The page behind it can't scroll.
 */
export function Sheet({
  onClose,
  children,
  label,
}: {
  onClose: () => void;
  /** Pass a function to get an animated `close` for buttons inside the sheet. */
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
  label: string;
}) {
  useScrollLock();
  const isMobile = useIsMobile();
  const [closing, setClosing] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const closingRef = useRef(false);

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setDragging(false);
    setClosing(true);
    setTimeout(onClose, EXIT_MS);
  }, [onClose]);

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

  // Drag to dismiss (touch). Native listeners so we can stop the page from scrolling while dragging.
  useEffect(() => {
    const el = panelRef.current;
    if (!el || !isMobile) return;
    let startY = 0;
    let startScroll = 0;
    /** Recent finger positions, to tell a flick from a slow drag. */
    let samples: { y: number; t: number }[] = [];
    let active = false;
    let current = 0;

    const onStart = (e: TouchEvent) => {
      startY = e.touches[0].clientY;
      samples = [{ y: startY, t: performance.now() }];
      startScroll = el.scrollTop;
      active = false;
      current = 0;
    };
    const onMove = (e: TouchEvent) => {
      const y = e.touches[0].clientY;
      const dy = y - startY;
      if (!active && dy > 4 && startScroll <= 0 && el.scrollTop <= 0) {
        active = true;
        setDragging(true);
      }
      if (!active) return;
      e.preventDefault();
      const now = performance.now();
      samples.push({ y, t: now });
      samples = samples.filter((p) => now - p.t <= FLICK_WINDOW_MS);
      // Down follows the finger; up only stretches a little, like a rubber band.
      current = dy >= 0 ? dy : -Math.pow(Math.min(-dy, 160), 0.6);
      setDragY(current);
    };
    const onEnd = () => {
      if (!active) return;
      active = false;
      const now = performance.now();
      const recent = samples.filter((p) => now - p.t <= FLICK_WINDOW_MS);
      const first = recent[0];
      const last = recent.at(-1);
      const velocity = first && last && last.t > first.t ? (last.y - first.y) / (last.t - first.t) : 0;
      setDragging(false);
      if (current > DRAG_CLOSE_PX || (velocity > FLICK_VELOCITY && current > 20)) close();
      else setDragY(0); // springs back (see the transition below)
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [isMobile, close]);

  const panelStyle: React.CSSProperties = isMobile
    ? {
        transform: closing ? "translateY(100%)" : dragY ? `translateY(${dragY}px)` : undefined,
        // Following the finger: no transition. Closing: slides away. Let go early: springs back with a small bounce.
        transition: dragging
          ? "none"
          : closing
            ? `transform ${EXIT_MS}ms cubic-bezier(0.4, 0, 1, 1)`
            : "transform 380ms cubic-bezier(0.34, 1.45, 0.64, 1)",
        paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
      }
    : {
        opacity: closing ? 0 : 1,
        transform: closing ? "scale(0.96) translateY(6px)" : undefined,
        transition: `opacity ${EXIT_MS}ms ease, transform ${EXIT_MS}ms ease`,
      };
  const backdropOpacity = closing ? 0 : dragY ? Math.max(0.15, 1 - dragY / 400) : 1;

  return createPortal(
    <CloseProvider value={close}>
      <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-4">
        <div
          className="absolute inset-0 touch-none bg-black/55 backdrop-blur-[2px] [animation:fade-in_200ms_ease-out]"
          style={{ opacity: backdropOpacity, transition: dragging ? "none" : `opacity ${EXIT_MS}ms ease` }}
          onClick={close}
        />
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          style={panelStyle}
          className="relative max-h-[90dvh] w-full overflow-y-auto overscroll-contain rounded-t-[28px] border border-line-strong bg-surface p-4 shadow-2xl [animation:sheet-up_280ms_cubic-bezier(0.2,0.8,0.2,1)] sm:max-w-md sm:rounded-[28px] sm:p-5 sm:[animation:pop-in_180ms_ease-out]"
        >
          <div className="sticky -top-4 z-10 -mx-4 -mt-4 mb-2 flex justify-center bg-surface pt-3 pb-2 sm:hidden">
            <span
              className={`h-1.5 rounded-full transition-all duration-200 ${dragging ? "w-14 bg-fg/45" : "w-10 bg-fg/20"}`}
            />
          </div>
          {typeof children === "function" ? <WithClose render={children} /> : children}
        </div>
      </div>
    </CloseProvider>,
    document.body,
  );
}
