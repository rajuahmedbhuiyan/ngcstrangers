"use client";

import { useLayoutEffect } from "react";

/** How many layers are open now. They can close in any order, so only the last one lets the page go. */
let open = 0;

function lock() {
  if (open++) return;
  const root = document.documentElement;
  // On a computer the scrollbar takes up room: keep that, or the page would jump sideways.
  const bar = window.innerWidth - root.clientWidth;
  root.style.overflow = "hidden";
  if (bar > 0) document.body.style.paddingRight = `${bar}px`;
}

function unlock() {
  if (--open) return;
  document.documentElement.style.overflow = "";
  document.body.style.paddingRight = "";
}

/** The page behind a sheet or a full-screen layer stays still. */
export function useScrollLock() {
  useLayoutEffect(() => {
    lock();
    return unlock;
  }, []);
}
