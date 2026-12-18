"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useIsMobile } from "@/lib/useMediaQuery";
import { CloseProvider, Sheet, useCloseSheet } from "./Sheet";

/** Desktop dropdown with enter/exit animation; closes on outside click and Esc. */
function Dropdown({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    setTimeout(onClose, 140);
  }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close]);

  return (
    <CloseProvider value={close}>
      {createPortal(<div className="fixed inset-0 z-40" onClick={close} aria-hidden />, document.body)}
      <div
        // On a short screen (phone on its side, small laptop) it scrolls instead of running off the bottom.
        className="absolute top-full right-0 z-50 mt-2 max-h-[calc(100dvh-5.5rem)] w-72 origin-top-right overflow-y-auto overscroll-contain rounded-[24px] border border-line-strong bg-surface p-1.5 shadow-2xl shadow-black/40 [animation:pop-in_160ms_ease-out]"
        style={{
          opacity: closing ? 0 : 1,
          transform: closing ? "scale(0.96) translateY(-4px)" : undefined,
          transition: "opacity 140ms ease, transform 140ms ease",
        }}
      >
        {children}
      </div>
    </CloseProvider>
  );
}

/**
 * Dropdown under its trigger on desktop, draggable bottom sheet on mobile.
 * Render inside a `relative` wrapper next to the trigger button.
 */
export function MenuPopover({
  open,
  onClose,
  label,
  children,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: React.ReactNode;
}) {
  const isMobile = useIsMobile();
  if (!open) return null;
  return isMobile ? (
    <Sheet onClose={onClose} label={label}>
      {children}
    </Sheet>
  ) : (
    <Dropdown onClose={onClose}>{children}</Dropdown>
  );
}

export const menuRow =
  "flex w-full items-center gap-3.5 rounded-2xl px-3.5 py-3 text-left text-[15px] font-medium transition-colors duration-150 hover:bg-fg/5 active:bg-fg/10";

/** A menu row that closes the menu with its exit animation, then runs `onSelect`. */
export function MenuAction({
  onSelect,
  className = "",
  children,
}: {
  onSelect: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  const close = useCloseSheet();
  return (
    <button
      type="button"
      className={`${menuRow} ${className}`}
      onClick={() => {
        close();
        setTimeout(onSelect, 160);
      }}
    >
      {children}
    </button>
  );
}
