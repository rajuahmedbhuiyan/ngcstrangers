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
    const onScroll = () => {
      if (el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_PX) atBottom.current = true;
      else if (el.scrollTop < lastTop) atBottom.current = false;
      lastTop = el.scrollTop;
    };
    const observer = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    });
    el.addEventListener("scroll", onScroll, { passive: true });
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, [ref]);

  return atBottom;
}
