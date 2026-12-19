"use client";

import { useEffect, type RefObject } from "react";

/** Moved less than this, it's still a click. */
const DRAG_PX = 5;
/** How far it glides on after a flick, as milliseconds at the speed it had. */
const GLIDE_MS = 220;

/** A mouse has steps; a trackpad moves smoothly, and can already go sideways by itself. */
const isMouseWheel = (e: WheelEvent) =>
  !e.deltaX && (e.deltaMode !== 0 || (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY! % 120 === 0);

/** Lets a mouse scroll something sideways: by turning the wheel over it, or by dragging it. */
export function useMouseScroll(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    // ---------- the wheel ----------
    let goal = 0;
    let turnedAt = 0;
    let pageAt = -Infinity;
    const onPage = () => (pageAt = performance.now());
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.shiftKey || !isMouseWheel(e)) return;
      const now = performance.now();
      if (now - pageAt < 200) return; // the page is being scrolled and this only passed under the mouse
      const from = now - turnedAt < 300 ? goal : el.scrollLeft;
      const px = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? el.clientWidth : 1;
      const to = Math.min(Math.max(from + e.deltaY * px, 0), el.scrollWidth - el.clientWidth);
      if (Math.abs(to - el.scrollLeft) < 1) return; // at the end: the page scrolls on
      e.preventDefault();
      goal = to;
      turnedAt = now;
      el.scrollTo({ left: to, behavior: "smooth" });
    };

    // ---------- dragging ----------
    let stop: (() => void) | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0 || stop) return;
      const { clientX: x } = e;
      const start = el.scrollLeft;
      let dragging = false;
      let samples = [{ x, t: e.timeStamp }];
      const onMove = (m: PointerEvent) => {
        if (!(m.buttons & 1)) return onUp(m); // let go outside the window
        if (!dragging && Math.abs(m.clientX - x) < DRAG_PX) return;
        dragging = true;
        samples = [...samples.filter((s) => m.timeStamp - s.t < 80), { x: m.clientX, t: m.timeStamp }];
        el.scrollLeft = start - (m.clientX - x);
      };
      const onUp = (u: PointerEvent) => {
        stop?.();
        if (!dragging) return;
        // Letting go isn't a click on the tile under the mouse.
        const noClick = (c: MouseEvent) => {
          c.preventDefault();
          c.stopPropagation();
        };
        window.addEventListener("click", noClick, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", noClick, true));
        const first = samples.find((s) => u.timeStamp - s.t < 80);
        const speed = first && u.timeStamp > first.t ? (u.clientX - first.x) / (u.timeStamp - first.t) : 0;
        if (Math.abs(speed) > 0.1) el.scrollBy({ left: -speed * GLIDE_MS, behavior: "smooth" });
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
      stop = () => {
        stop = null;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };
    };

    window.addEventListener("scroll", onPage, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", onDown);
    return () => {
      stop?.();
      window.removeEventListener("scroll", onPage);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onDown);
    };
  }, [ref]);
}
