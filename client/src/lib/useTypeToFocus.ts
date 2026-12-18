"use client";

import { useEffect, type RefObject } from "react";

/** Start typing (or paste) anywhere on the page and it goes into the message box. */
export function useTypeToFocus(form: RefObject<HTMLFormElement | null>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const paste = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "v";
      // "Process" is what some Bangla keyboards send. Space is left alone: it presses buttons and scrolls.
      const typing = !e.ctrlKey && !e.metaKey && ((e.key.length === 1 && e.key !== " ") || e.key === "Process");
      if (e.defaultPrevented || !(typing || paste)) return;
      const at = document.activeElement;
      if (at instanceof HTMLElement && (at.isContentEditable || at.matches("input, textarea, select"))) return;
      if (document.querySelector('[role="dialog"]')) return;
      // Focusing during keydown means this same key press lands in the box.
      form.current?.querySelector("textarea")?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [form, enabled]);
}
