"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const NEAR_PX = 200;
const GLIDE_MS = 220;
/** After the area changes size (keyboard), when to check that Safari really shows the bottom. */
const SETTLE_MS = [60, 250, 500];

const maxTop = (el: HTMLElement) => el.scrollHeight - el.clientHeight;

/**
 * Keeps a chat scrolled to its newest message:
 * - opens at the bottom when history first appears (reload, reconnect), before paint
 * - stays there when the area changes size (keyboard opens or closes, reply preview, multi-line draft)
 * - stays there when the messages themselves grow (a reaction, "Sent" or "Seen" under the last one)
 *
 * The messages must be in one element inside the scrolling one.
 *
 * `atBottom`: whether the reader was at the bottom before the newest message came in. Only scrolling up changes that,
 * so a very tall message or a burst of messages doesn't stop the chat from following along.
 * A finger dragging up counts right away, even near the bottom: a new message must not pull the chat away from it.
 *
 * `glide`: scrolls smoothly to the bottom. Not the browser's own smooth scrolling: that heads for where the bottom was
 * when it started, so a keyboard closing meanwhile leaves the chat scrolled past its end. This looks every frame.
 */
export function useStickToBottom(ref: RefObject<HTMLElement | null>, count: number) {
  const hadItems = useRef(false);
  const atBottom = useRef(true);
  const touching = useRef(false);
  const frame = useRef(0);

  const glide = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    cancelAnimationFrame(frame.current);
    atBottom.current = true;
    const distance = maxTop(el) - el.scrollTop;
    if (distance < 1) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.scrollTop = maxTop(el);
      return;
    }
    let start = 0;
    const step = (now: number) => {
      if (touching.current) return; // the finger decides
      start ||= now;
      const left = Math.max(0, 1 - (now - start) / GLIDE_MS);
      el.scrollTop = maxTop(el) - distance * left ** 3;
      if (left > 0) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, [ref]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && count > 0 && !hadItems.current) {
      el.scrollTop = el.scrollHeight;
      atBottom.current = true;
    }
    hadItems.current = count > 0;
  }, [ref, count]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let lastTop = el.scrollTop;
    let resizedAt = -Infinity;
    let timers: ReturnType<typeof setTimeout>[] = [];
    const isNear = () => maxTop(el) - el.scrollTop < NEAR_PX;

    /**
     * iPhone: when the area grows (keyboard closes) Safari can keep showing the old position, past the end of the chat,
     * while it reports the right one. Setting the same position again does nothing, so move a pixel away and back.
     */
    const realign = () => {
      if (touching.current || maxTop(el) < 1 || maxTop(el) - el.scrollTop > 2) return;
      el.scrollTop = maxTop(el) - 1;
      requestAnimationFrame(() => {
        if (!touching.current) el.scrollTop = maxTop(el);
      });
    };
    const settle = () => {
      timers.forEach(clearTimeout);
      timers = SETTLE_MS.map((ms) => setTimeout(realign, ms));
    };

    const onScroll = () => {
      const up = el.scrollTop < lastTop;
      if (up && (touching.current || !isNear())) atBottom.current = false;
      else if (isNear()) atBottom.current = true;
      lastTop = el.scrollTop;
    };
    const onTouchStart = () => {
      touching.current = true;
      cancelAnimationFrame(frame.current);
    };
    const onTouchEnd = () => {
      touching.current = false;
      if (isNear()) atBottom.current = true;
      if (performance.now() - resizedAt < 1000) settle(); // the keyboard moved under the finger
    };
    const onWheel = () => cancelAnimationFrame(frame.current);
    const observer = new ResizeObserver((entries) => {
      if (!entries.some((e) => e.target === el)) {
        if (atBottom.current && !touching.current) glide();
        return;
      }
      resizedAt = performance.now();
      if (atBottom.current && !touching.current) {
        cancelAnimationFrame(frame.current);
        el.scrollTop = el.scrollHeight;
      }
      settle();
    });
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchEnd);
    el.addEventListener("wheel", onWheel, { passive: true });
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => {
      cancelAnimationFrame(frame.current);
      timers.forEach(clearTimeout);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
      el.removeEventListener("wheel", onWheel);
      observer.disconnect();
    };
  }, [ref, glide]);

  return { atBottom, glide };
}
