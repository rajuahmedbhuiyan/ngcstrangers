"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const NEAR_PX = 200;

/**
 * Keeps a chat scrolled to its newest message:
 * - opens at the bottom when history first appears (reload, reconnect), before paint
 * - stays there when the area shrinks (keyboard opens, reply preview, multi-line draft)
 *
 * Returns whether the reader was at the bottom before the newest message came in. Only scrolling up changes that,
 * so a very tall message or a burst of messages doesn't stop the chat from following along.
 * A finger dragging up counts right away, even near the bottom: a new message must not pull the chat away from it.
 */
export function useStickToBottom(ref: RefObject<HTMLElement | null>, count: number) {
  const hadItems = useRef(false);
  const atBottom = useRef(true);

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
    let touching = false;
    const isNear = () => el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_PX;
    const onScroll = () => {
      const up = el.scrollTop < lastTop;
      if (up && (touching || !isNear())) atBottom.current = false;
      else if (isNear()) atBottom.current = true;
      lastTop = el.scrollTop;
    };
    const onTouchStart = () => {
      touching = true;
    };
    const onTouchEnd = () => {
      touching = false;
      if (isNear()) atBottom.current = true;
    };
    const observer = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    });
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchEnd);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
      observer.disconnect();
    };
  }, [ref]);

  return atBottom;
}
