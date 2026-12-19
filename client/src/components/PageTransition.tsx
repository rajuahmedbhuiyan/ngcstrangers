"use client";

import { useLayoutEffect, useRef, ViewTransition } from "react";

/** The page the visit began on. */
let firstPage: object | null = null;

const byDirection = {
  "nav-forward": "nav-forward",
  "nav-back": "nav-back",
  default: "page-fade",
};

/**
 * Animates a page when the route changes: slides left going deeper, right going back, and fades when no direction was
 * given. Wrap each page's content, and give its outer element the `page` class.
 *
 * Phones skip this (see `noTransitionsScript` in layout.tsx): there the new page just fades in quickly (`.page` in
 * globals.css).
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  // From the first page change on, pages show up right away instead of replaying their opening animation.
  // Compares pages, and doesn't just wait for one to go: in development React puts every page on twice, and then the first
  // one would already count as a page change and blink.
  const page = useRef({});
  useLayoutEffect(() => {
    firstPage ??= page.current;
    if (firstPage !== page.current) document.documentElement.classList.add("visited");
  }, []);

  return (
    <ViewTransition enter={byDirection} exit={byDirection} default="none">
      {children}
    </ViewTransition>
  );
}
