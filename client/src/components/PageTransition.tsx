import { ViewTransition } from "react";

const byDirection = {
  "nav-forward": "nav-forward",
  "nav-back": "nav-back",
  default: "page-fade",
};

/**
 * Animates a page in and out when the route changes: slides left going deeper,
 * right going back, and fades when no direction was given. Wrap each page's content.
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter={byDirection} exit={byDirection} default="none">
      {children}
    </ViewTransition>
  );
}
