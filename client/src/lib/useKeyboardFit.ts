"use client";

import { useEffect, type RefObject } from "react";

/** Close to the motion of the iPhone keyboard itself, so the input rides along with it. */
const GLIDE = "height 280ms cubic-bezier(0.38, 0.7, 0.125, 1)";
const KB_KEY = "ngc_kb_height";

const isField = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable ||
    t.tagName === "TEXTAREA" ||
    (t.tagName === "INPUT" && !/^(checkbox|radio|button|submit|file|range|color)$/.test((t as HTMLInputElement).type)));

/**
 * Keeps a full-height chat page in the space above the phone's keyboard, and puts it back when the keyboard closes.
 *
 * iOS doesn't shrink the page for the keyboard: it pushes the whole page up instead, and reports the new size late
 * (on closing, sometimes not at all). Waiting for that makes the input jump twice and float mid-screen for a moment.
 * So this moves first and corrects after:
 * - focus: shrinks right away to the keyboard height seen last time (remembered), then fixes it to the real size;
 * - blur: grows back right away, gliding down together with the keyboard.
 */
export function useKeyboardFit(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    const view = window.visualViewport;
    if (!el || !view || !window.matchMedia("(pointer: coarse)").matches) return;

    let kb = Number(localStorage.getItem(KB_KEY)) || 0;
    let current = 0; // height we set (0 = full page)
    const full = () => document.documentElement.clientHeight;

    const set = (h: number) => {
      if (Math.abs(h - current) < 2) return;
      // A big move glides with the keyboard; small corrections (e.g. the suggestion bar appearing) snap.
      el.style.transition = Math.abs(h - current) > 40 ? GLIDE : "none";
      el.style.height = h ? `${h}px` : "";
      current = h;
    };
    const pin = () => {
      if (window.scrollY || view.offsetTop) window.scrollTo(0, 0);
    };

    const fit = () => {
      if (view.scale > 1.05) return; // pinch-zoomed: leave the page alone
      const gap = full() - view.height;
      if (gap <= 100) {
        set(0); // no keyboard (also: a hardware keyboard, where none appears)
      } else if (isField(document.activeElement)) {
        if (Math.abs(gap - kb) > 2) localStorage.setItem(KB_KEY, String((kb = gap)));
        set(view.height);
      }
      // A keyboard-sized gap with nothing focused is Safari reporting late while the keyboard goes away: ignore it.
      pin();
    };

    let timers: ReturnType<typeof setTimeout>[] = [];
    const later = (...ms: number[]) => {
      timers.forEach(clearTimeout);
      timers = ms.map((t) => setTimeout(fit, t));
    };

    const onFocusIn = (e: FocusEvent) => {
      if (!isField(e.target)) return;
      if (kb) set(full() - kb); // guess now, correct when Safari reports the real size
      pin();
      later(600, 1100); // by then Safari has reported the real size (or there's no on-screen keyboard)
    };
    const onFocusOut = (e: FocusEvent) => {
      if (isField(e.relatedTarget)) return; // just moving to another field: the keyboard stays
      set(0);
      pin();
      later(350, 700); // Safari may still report a size: settle on it
    };

    view.addEventListener("resize", fit);
    view.addEventListener("scroll", pin);
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("focusout", onFocusOut);
    return () => {
      timers.forEach(clearTimeout);
      view.removeEventListener("resize", fit);
      view.removeEventListener("scroll", pin);
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("focusout", onFocusOut);
      el.style.height = "";
      el.style.transition = "";
    };
  }, [ref]);
}
