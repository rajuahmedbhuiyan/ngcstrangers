"use client";

import { useEffect, type RefObject } from "react";

/**
 * Keeps a full-height chat page in the space above the phone's keyboard, and puts it back when the keyboard closes.
 *
 * iOS doesn't shrink the page for the keyboard. It pushes the whole page up instead, and often leaves it there
 * afterwards, with the input floating in the middle of the screen.
 */
export function useKeyboardFit(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    const view = window.visualViewport;
    if (!el || !view || !window.matchMedia("(pointer: coarse)").matches) return;

    const fit = () => {
      if (view.scale > 1.05) return; // pinch-zoomed: leave the page alone
      const open = document.documentElement.clientHeight - view.height > 100;
      el.style.height = open ? `${view.height}px` : "";
      if (window.scrollY || view.offsetTop) window.scrollTo(0, 0);
    };
    // Safari reports the final size late, or not at all, when the keyboard closes.
    let timers: ReturnType<typeof setTimeout>[] = [];
    const onBlur = () => {
      timers.forEach(clearTimeout);
      timers = [60, 250, 600].map((ms) => setTimeout(fit, ms));
    };

    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    window.addEventListener("focusout", onBlur);
    return () => {
      timers.forEach(clearTimeout);
      view.removeEventListener("resize", fit);
      view.removeEventListener("scroll", fit);
      window.removeEventListener("focusout", onBlur);
      el.style.height = "";
    };
  }, [ref]);
}
