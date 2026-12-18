"use client";

import { useEffect, useEffectEvent, type RefObject } from "react";

const SCROLL_PX = 10;

/**
 * Dims the chat while a message's reaction bar is open. Taps outside that message only close the bar, and scrolling
 * closes it too. The dimming itself never takes touches: a layer that did would block scrolling the chat under it.
 */
export function ActionsBackdrop({
  messageId,
  scrollRef,
  onClose,
}: {
  messageId: string;
  scrollRef: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const close = useEffectEvent(onClose);

  useEffect(() => {
    const scroller = scrollRef.current;
    let startY = 0;

    const onClick = (e: MouseEvent) => {
      if (document.getElementById(`msg-${messageId}`)?.contains(e.target as Node)) return;
      // Only close: the tap must not also press Skip, open a photo or pick another message.
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    // On iPhone, tapping the message box focuses it without a click (see Composer).
    const onFocus = (e: FocusEvent) => {
      if (e.target instanceof HTMLTextAreaElement) close();
    };
    const onTouchStart = (e: TouchEvent) => {
      startY = e.touches[0].clientY;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (Math.abs(e.touches[0].clientY - startY) > SCROLL_PX) close();
    };
    const onWheel = () => close();

    window.addEventListener("click", onClick, true);
    window.addEventListener("focusin", onFocus);
    scroller?.addEventListener("touchstart", onTouchStart, { passive: true });
    scroller?.addEventListener("touchmove", onTouchMove, { passive: true });
    scroller?.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("focusin", onFocus);
      scroller?.removeEventListener("touchstart", onTouchStart);
      scroller?.removeEventListener("touchmove", onTouchMove);
      scroller?.removeEventListener("wheel", onWheel);
    };
  }, [messageId, scrollRef]);

  return <div aria-hidden className="pointer-events-none fixed inset-0 z-20 bg-black/30" />;
}
