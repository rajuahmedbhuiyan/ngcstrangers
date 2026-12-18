"use client";

import { useEffect, type RefObject } from "react";

const isIOS = () =>
  /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/**
 * iPhone/iPad only: keeps a full-screen chat exactly on the part of the page Safari shows, so its header stays at
 * the top and its input right above the keyboard.
 *
 * Safari doesn't resize the page for the keyboard: it slides its view over the page instead. The visual viewport
 * says where that view is (offsetTop) and how tall (height). The chat is fixed to the layout and placed on it,
 * following what Safari reports. Nothing is scrolled or guessed, so this never fights Safari's own movement.
 * Android resizes the page for the keyboard by itself (see `interactiveWidget` in the root layout).
 */
export function useFollowViewport(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    const view = window.visualViewport;
    if (!el || !view || !isIOS()) return;

    let frame = 0;
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (view.scale > 1.05) return; // pinch-zoomed: leave it where it is
        el.style.height = `${view.height}px`;
        el.style.transform = view.offsetTop ? `translateY(${view.offsetTop}px)` : "";
      });
    };
    // Safari reports the final size late (sometimes only after the keyboard has gone): look again a few times.
    let timers: ReturnType<typeof setTimeout>[] = [];
    const settle = () => {
      follow();
      timers.forEach(clearTimeout);
      timers = [100, 300, 600].map((ms) => setTimeout(follow, ms));
    };

    Object.assign(el.style, { position: "fixed", top: "0", left: "0", right: "0" });
    follow();
    view.addEventListener("resize", follow);
    view.addEventListener("scroll", follow);
    window.addEventListener("focusin", settle);
    window.addEventListener("focusout", settle);
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
      view.removeEventListener("resize", follow);
      view.removeEventListener("scroll", follow);
      window.removeEventListener("focusin", settle);
      window.removeEventListener("focusout", settle);
      for (const p of ["position", "top", "left", "right", "height", "transform"] as const) el.style[p] = "";
    };
  }, [ref]);
}
