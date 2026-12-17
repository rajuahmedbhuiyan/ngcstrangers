"use client";

import { useLayoutEffect, ViewTransition } from "react";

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
  useLayoutEffect(() => () => document.documentElement.classList.add("visited"), []);

  return (
    <ViewTransition enter={byDirection} exit={byDirection} default="none">
      {children}
    </ViewTransition>
  );
}
